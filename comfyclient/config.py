#!/usr/bin/env python3
"""
ComfyClient Queue & Settings Store.

Manages data/image_prompt_queue.json and data/settings.json.
Provides thread-safe atomic operations with item identity anchored on `id`.
"""

import os
import json
import time
import copy
import base64
import hashlib
import random
import tempfile
import threading
from typing import Any, Dict, List, Optional

RUNTIME_KEYS = (
    "status",
    "error",
    "outputs",
    "gallery",
    "promptId",
    "seed",
    "completed",
    "repeatCount",
    "repeatTotal",
)

DEFAULT_SETTINGS = {
    "engine_mode": "comfy",  # "comfy" or "sdcpp" (lite mode)
    "comfyUrl": "http://127.0.0.1:8188",
    "sdcppUrl": "http://127.0.0.1:1234",
    "timeout": 0,  # 0 = wait forever
    "output_format": "png",  # "png", "webp", or "avif"
    "multi_gen_mode": "multi_request",  # "multi_request" or "batch_size"
    "default_workflow": {},
    "saved_workflows": {},
    "default_loras": [],
    "default_checkpoint": "",
    "default_width": 832,
    "default_height": 1216,
    "default_aspect_ratio": "2:3",
    "lora_config": {
        "node_id": "45",
        "sample_json": '{\n  "lora_1": {\n    "on": true,\n    "lora": "{{lora}}",\n    "strength": 1.0\n  }\n}',
    },
    "defaults_by_purpose": {
        "avatar": {
            "width": 832,
            "height": 1216,
            "checkpoint": "",
            "aspect_ratio": "2:3",
        },
        "greeting": {
            "width": 1216,
            "height": 832,
            "checkpoint": "",
            "aspect_ratio": "16:9",
        },
        "greeting_bg": {
            "width": 1216,
            "height": 832,
            "checkpoint": "",
            "aspect_ratio": "16:9",
        },
        "scenario_avatar": {
            "width": 832,
            "height": 1216,
            "checkpoint": "",
            "aspect_ratio": "2:3",
        },
        "default": {
            "width": 832,
            "height": 1216,
            "checkpoint": "",
            "aspect_ratio": "2:3",
        },
    },
}


def _externalize_data_url(val: Any, queue_path: str) -> Any:
    """Writes data:image/...;base64,... blobs directly as AVIF files in data/outputs/ and returns a file:// URI."""
    if not isinstance(val, str) or not val.startswith("data:image/") or ";base64," not in val:
        return val
    try:
        import io
        header, b64 = val.split(";base64,", 1)
        raw = base64.b64decode(b64)
        digest = hashlib.sha1(raw).hexdigest()[:16]
        out_dir = os.path.join(os.path.dirname(os.path.abspath(queue_path)), "outputs")
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, f"cache_{digest}.avif")
        if not os.path.exists(out_path):
            try:
                from PIL import Image
                with Image.open(io.BytesIO(raw)) as img:
                    img.save(out_path, format="AVIF", quality=80)
            except Exception:
                ext = "webp" if "webp" in header else ("jpg" if ("jpeg" in header or "jpg" in header) else "png")
                out_path = os.path.join(out_dir, f"cache_{digest}.{ext}")
                if not os.path.exists(out_path):
                    with open(out_path, "wb") as f:
                        f.write(raw)
        return f"file://{out_path}"
    except Exception:
        return val


def _normalize_media_entry(entry: Any, queue_path: str) -> Any:
    if not isinstance(entry, dict):
        return entry
    out = {}
    for k, v in entry.items():
        if k == "b64_bytes" or isinstance(v, (bytes, bytearray)):
            continue
        if isinstance(v, str) and v.startswith("data:image/"):
            out[k] = _externalize_data_url(v, queue_path)
        else:
            out[k] = v
    fp = out.get("filepath")
    if isinstance(fp, str) and fp and not os.path.exists(fp.replace("file://", "")):
        fn = out.get("filename") or os.path.basename(fp)
        if fn:
            data_dir = os.path.dirname(os.path.abspath(queue_path))
            repo_dir = os.path.dirname(data_dir)
            candidates = (
                os.path.join(data_dir, "outputs", fn),
                os.path.join(repo_dir, "outputs", fn),
                os.path.join(repo_dir, "comfyclient", "outputs", fn),
            )
            matched = None
            for candidate in candidates:
                if os.path.exists(candidate):
                    matched = candidate
                    break
            if matched:
                print(f"[comfyclient] Remapped missing filepath: {fp} -> {matched}")
                out["filepath"] = matched
            else:
                print(f"[comfyclient] Could not remap missing media '{fn}' (old={fp}); checked={list(candidates)}")
    return out


class PromptQueue:
    """Thread-safe JSON queue backed by data/image_prompt_queue.json."""

    DEFAULT_PATH = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "data",
        "image_prompt_queue.json",
    )

    def __init__(self, path: Optional[str] = None):
        self.path = path or self.DEFAULT_PATH
        self._items: List[Dict[str, Any]] = []
        self._lock = threading.RLock()
        self._mtime: float = 0.0
        self._load()

    def _load(self):
        if os.path.exists(self.path):
            try:
                with open(self.path, "r", encoding="utf-8") as f:
                    raw_text = f.read()
                data = json.loads(raw_text) if raw_text.strip() else []
                raw_items = data if isinstance(data, list) else []
                self._items = [self._normalize(it, queue_path=self.path) for it in raw_items]
                self._mtime = os.path.getmtime(self.path)
                # Auto-migrate old queue files containing base64 data:image/ blobs or remapped filepaths
                if "data:image/" in raw_text or json.dumps(self._items, default=str) != json.dumps(raw_items, default=str):
                    self.save()
            except Exception:
                self._items = []
        else:
            self._items = []

        # Interrupted jobs should be marked failed on fresh start
        for it in self._items:
            if it.get("status") in ("running", "pending"):
                it["status"] = "failed"
                it["error"] = "interrupted by restart"

    def _check_reload(self):
        """Live disk reload: checks if data/image_prompt_queue.json was updated on disk by CharGenUI.
        If file modification time is newer than self._mtime, reloads and merges with in-memory status."""
        if not os.path.exists(self.path):
            return
        try:
            current_mtime = os.path.getmtime(self.path)
        except OSError:
            return
        if current_mtime <= self._mtime:
            return

        try:
            with open(self.path, "r", encoding="utf-8") as f:
                data = json.load(f)
            raw_items = data if isinstance(data, list) else []
        except Exception:
            return

        runtime_by_id = {}
        for it in self._items:
            k = it.get("id") or it.get("name")
            if k:
                runtime_by_id[k] = it

        merged = []
        for raw in raw_items:
            k = raw.get("id") or raw.get("name")
            old = runtime_by_id.get(k) or {}
            merged.append(self._normalize(raw, old=old, queue_path=self.path))

        self._items = merged
        self._mtime = current_mtime

    def save(self):
        folder = os.path.dirname(self.path) or "."
        os.makedirs(folder, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=folder, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(self._items, f, indent=2, default=str)
            os.replace(tmp, self.path)
            try:
                self._mtime = os.path.getmtime(self.path)
            except OSError:
                pass
        except Exception:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
            raise

    @staticmethod
    def _normalize(item: Dict[str, Any], old: Optional[Dict[str, Any]] = None, name: Optional[str] = None, queue_path: Optional[str] = None) -> Dict[str, Any]:
        q_path = queue_path or PromptQueue.DEFAULT_PATH
        old = old or {}
        item_id = item.get("id") or old.get("id") or f"ipq_{int(time.time()*1000)}_{random.randint(100, 999)}"
        char_name = item.get("characterName") or old.get("characterName") or ""
        purpose = item.get("imagePurpose") or old.get("imagePurpose") or "avatar"

        # Determine a human-readable display name
        item_name = name or item.get("name") or old.get("name")
        if not item_name or (char_name and item_name == char_name):
            purpose_label = (
                "Chat BG" if purpose == "greeting_bg" else (
                    "Greeting Scene" if purpose == "greeting" else (
                        "Scenario" if purpose == "scenario_avatar" else "Avatar"
                    )
                )
            )
            short_id = str(item_id).split("_")[-1][:5] if item_id else ""
            if char_name and short_id:
                item_name = f"{char_name} - {purpose_label} ({short_id})"
            elif char_name:
                item_name = f"{char_name} - {purpose_label}"
            else:
                item_name = item_id

        params = dict(old.get("params", {}))
        if isinstance(item.get("params"), dict):
            params.update(item["params"])

        # Bridge CharGenUI prompt fields into params
        pos_prompt = (
            item.get("positivePrompt")
            or item.get("prompt")
            or old.get("positivePrompt")
            or old.get("prompt")
        )
        if pos_prompt and "positive" not in params:
            params["positive"] = pos_prompt

        neg_prompt = item.get("negativePrompt") or old.get("negativePrompt")
        if neg_prompt is not None and "negative" not in params:
            params["negative"] = neg_prompt

        out: Dict[str, Any] = {
            "id": item_id,
            "name": item_name,
            "characterName": char_name or item_name,
            "characterId": item.get("characterId") or old.get("characterId") or "",
            "imagePurpose": purpose,
            "positivePrompt": params.get("positive", ""),
            "negativePrompt": params.get("negative", ""),
            "prompt": params.get("positive", ""),
            "workflow": item.get("workflow", old.get("workflow", {})),
            "lora": item.get("lora", old.get("lora", [])),
            "params": params,
            "targetModel": item.get("targetModel", old.get("targetModel", "flux")),
            "status": item.get("status", old.get("status", "queued")),
            "error": item.get("error", old.get("error", "")),
            "outputs": [
                _normalize_media_entry(o, q_path)
                for o in (item.get("outputs") or old.get("outputs") or [])
            ],
            "gallery": [
                _normalize_media_entry(g, q_path)
                for g in (item.get("gallery") or old.get("gallery") or [])
            ],
            "promptId": item.get("promptId", old.get("promptId", None)),
            "seed": item.get("seed", old.get("seed", None)),
            "completed": bool(item.get("completed", old.get("completed", False))),
            "repeatCount": int(item.get("repeatCount") or old.get("repeatCount") or 0),
            "repeatTotal": int(item.get("repeatTotal") or old.get("repeatTotal") or 0),
        }

        for k in ("avatarDataUrl", "greetingDataUrl", "greetingBgDataUrl", "greetingIndex", "createdAt"):
            if k in item:
                out[k] = _externalize_data_url(item[k], q_path) if k.endswith("DataUrl") else item[k]
            elif k in old:
                out[k] = _externalize_data_url(old[k], q_path) if k.endswith("DataUrl") else old[k]

        for k in RUNTIME_KEYS:
            if k in ("outputs", "gallery"):
                continue
            if k in item:
                out[k] = item[k]
            elif k in old:
                out[k] = old[k]

        return out

    # ── Reads ───────────────────────────────────────────────────────────

    def all(self) -> List[Dict[str, Any]]:
        with self._lock:
            self._check_reload()
            return [copy.deepcopy(it) for it in self._items]

    def get(self, key: str) -> Optional[Dict[str, Any]]:
        if not key:
            return None
        with self._lock:
            self._check_reload()
            # 1. Exact match on id first (always unique)
            for it in self._items:
                if it.get("id") and it.get("id") == key:
                    return copy.deepcopy(it)
            # 2. Match on name
            for it in self._items:
                if it.get("name") == key:
                    return copy.deepcopy(it)
        return None

    def names(self) -> List[str]:
        with self._lock:
            self._check_reload()
            return [it.get("name", "") for it in self._items]

    def ids(self) -> List[str]:
        with self._lock:
            self._check_reload()
            return [it.get("id", "") for it in self._items]

    # ── Writes ──────────────────────────────────────────────────────────

    def mark_complete(self, key: str) -> bool:
        """Flag an item as ingested by CharGenUI and persist."""
        return self.set_runtime(key, completed=True)

    def set_runtime(self, key: str, **fields) -> bool:
        if not key:
            return False
        with self._lock:
            for it in self._items:
                if it.get("id") == key or it.get("name") == key:
                    if "outputs" in fields and isinstance(fields["outputs"], list):
                        fields["outputs"] = [
                            {k: v for k, v in o.items() if k != "b64_bytes" and not isinstance(v, (bytes, bytearray))}
                            if isinstance(o, dict) else o
                            for o in fields["outputs"]
                        ]
                    if "gallery" in fields and isinstance(fields["gallery"], list):
                        fields["gallery"] = [
                            {k: v for k, v in g.items() if not isinstance(v, (bytes, bytearray))}
                            if isinstance(g, dict) else g
                            for g in fields["gallery"]
                        ]
                    it.update(fields)
                    if "outputs" in it and isinstance(it["outputs"], list):
                        it["outputs"] = [
                            {k: v for k, v in o.items() if k != "b64_bytes" and not isinstance(v, (bytes, bytearray))}
                            if isinstance(o, dict) else o
                            for o in it["outputs"]
                        ]
                    self.save()
                    return True
            return False

    def clear_gallery(self, key: str) -> bool:
        """Clears all historical gallery images and outputs for an item."""
        with self._lock:
            for it in self._items:
                if it.get("id") == key or it.get("name") == key:
                    it["gallery"] = []
                    it["outputs"] = []
                    it["completed"] = False
                    self.save()
                    return True
            return False

    def delete_gallery_image(self, key: str, filename: str) -> bool:
        """Deletes a specific image from an item's gallery by filename."""
        if not filename:
            return False
        with self._lock:
            for it in self._items:
                if it.get("id") == key or it.get("name") == key:
                    g = it.get("gallery", [])
                    it["gallery"] = [
                        img for img in g if isinstance(img, dict) and img.get("filename") != filename
                    ]
                    it["outputs"] = [
                        img
                        for img in it.get("outputs", [])
                        if isinstance(img, dict) and img.get("filename") != filename
                    ]
                    self.save()
                    return True
            return False

    def mark_gallery_images_sent(self, key: str, filenames: List[str]) -> bool:
        """Mark specific gallery images as having been sent to character gallery."""
        if not key or not filenames:
            return False
        fns_set = set(filenames)
        with self._lock:
            for it in self._items:
                if it.get("id") == key or it.get("name") == key:
                    gallery = it.get("gallery", [])
                    changed = False
                    for g in gallery:
                        if isinstance(g, dict) and g.get("filename") in fns_set:
                            g["sentToCharacter"] = True
                            g["sentAt"] = int(time.time())
                            changed = True
                    if changed:
                        self.save()
                    return True
            return False

    def add(self, item: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            self._check_reload()
            new_item = self._normalize(item, queue_path=self.path)
            self._items.append(new_item)
            self.save()
            return copy.deepcopy(new_item)

    def replace(self, item: Dict[str, Any], key: Optional[str] = None) -> Dict[str, Any]:
        """Replace an existing item matching key or item.id; append if new."""
        item_id = item.get("id")
        target_key = key or item_id or item.get("name")

        with self._lock:
            self._check_reload()
            target_idx = -1
            if item_id:
                for i, it in enumerate(self._items):
                    if it.get("id") == item_id:
                        target_idx = i
                        break
            if target_idx == -1 and target_key:
                for i, it in enumerate(self._items):
                    if it.get("id") == target_key or it.get("name") == target_key:
                        target_idx = i
                        break

            if target_idx != -1:
                old = self._items[target_idx]
                target_name = item.get("name") or old.get("name")
                self._items[target_idx] = self._normalize(item, old=old, name=target_name, queue_path=self.path)
                self.save()
                return copy.deepcopy(self._items[target_idx])

            return self.add(item)

    def batch_update(
        self,
        item_keys: List[str],
        updates: Dict[str, Any],
        lora_action: str = "append",
    ) -> List[Dict[str, Any]]:
        """Batch update fields across multiple queue items.
        - item_keys: List of IDs or names to match. If empty or None, updates ALL items.
        - updates: Dictionary containing fields to update (e.g. lora, checkpoint, sampler, steps, cfg, width, height, positive_prefix, positive_suffix, negative_prefix, negative_suffix).
        - lora_action: 'append' (default: adds LoRA if not present), 'replace' (replaces whole LoRA list), 'remove' (removes matching LoRA).
        """
        keys_set = set(str(k) for k in item_keys) if item_keys else None
        updated_items: List[Dict[str, Any]] = []

        with self._lock:
            self._check_reload()
            for idx, it in enumerate(self._items):
                it_id = str(it.get("id") or "")
                it_name = str(it.get("name") or "")
                if keys_set is not None and it_id not in keys_set and it_name not in keys_set:
                    continue

                item_copy = copy.deepcopy(it)
                params = dict(item_copy.get("params") or {})

                # 1. Handle LoRA batch modification
                if "lora" in updates and updates["lora"] is not None:
                    raw_new_lora = updates["lora"]
                    if isinstance(raw_new_lora, str):
                        new_lora_list = [l.strip() for l in raw_new_lora.split(",") if l.strip()]
                    elif isinstance(raw_new_lora, list):
                        new_lora_list = [str(l).strip() for l in raw_new_lora if str(l).strip()]
                    else:
                        new_lora_list = []

                    existing_loras = item_copy.get("lora") or params.get("lora") or []
                    if isinstance(existing_loras, str):
                        existing_loras = [l.strip() for l in existing_loras.split(",") if l.strip()]
                    elif not isinstance(existing_loras, list):
                        existing_loras = []

                    if lora_action == "replace":
                        item_copy["lora"] = list(new_lora_list)
                        params["lora"] = list(new_lora_list)
                    elif lora_action == "remove":
                        # Strip weights for comparison: e.g. "my_lora" matches "my_lora:1.0"
                        def _base_name(s: str) -> str:
                            return s.split(":")[0].strip().lower().replace(".safetensors", "")
                        remove_bases = {_base_name(l) for l in new_lora_list}
                        filtered = [l for l in existing_loras if _base_name(l) not in remove_bases]
                        item_copy["lora"] = filtered
                        params["lora"] = filtered
                    else:
                        # append mode
                        merged = list(existing_loras)
                        def _base_name(s: str) -> str:
                            return s.split(":")[0].strip().lower().replace(".safetensors", "")
                        existing_bases = {_base_name(l) for l in existing_loras}
                        for nl in new_lora_list:
                            nb = _base_name(nl)
                            if nb not in existing_bases:
                                merged.append(nl)
                                existing_bases.add(nb)
                            else:
                                # Update weight of existing lora if specified
                                for mi, cur in enumerate(merged):
                                    if _base_name(cur) == nb:
                                        merged[mi] = nl
                                        break
                        item_copy["lora"] = merged
                        params["lora"] = merged

                # 2. Handle Checkpoint / Model
                if "checkpoint" in updates and updates["checkpoint"]:
                    params["checkpoint"] = updates["checkpoint"]

                # 3. Handle Sampler & Scheduler
                if "sampler" in updates and updates["sampler"]:
                    params["sampler"] = updates["sampler"]
                if "scheduler" in updates and updates["scheduler"]:
                    params["scheduler"] = updates["scheduler"]

                # 4. Handle Steps & CFG
                if "steps" in updates and updates["steps"] is not None:
                    try:
                        params["steps"] = int(updates["steps"])
                    except (ValueError, TypeError):
                        pass
                if "cfg" in updates and updates["cfg"] is not None:
                    try:
                        params["cfg"] = float(updates["cfg"])
                    except (ValueError, TypeError):
                        pass

                # 5. Handle Dimensions / Aspect Ratio
                if "width" in updates and updates["width"] is not None:
                    try:
                        params["width"] = int(updates["width"])
                    except (ValueError, TypeError):
                        pass
                if "height" in updates and updates["height"] is not None:
                    try:
                        params["height"] = int(updates["height"])
                    except (ValueError, TypeError):
                        pass
                if "aspect_ratio" in updates and updates["aspect_ratio"]:
                    params["aspect_ratio"] = updates["aspect_ratio"]

                # 6. Handle Positive Prompt additions / prepend / append
                if "positive_prefix" in updates and updates["positive_prefix"]:
                    cur_pos = str(params.get("positive") or "")
                    params["positive"] = f"{updates['positive_prefix'].strip()}, {cur_pos}".strip().strip(",")
                if "positive_suffix" in updates and updates["positive_suffix"]:
                    cur_pos = str(params.get("positive") or "")
                    params["positive"] = f"{cur_pos}, {updates['positive_suffix'].strip()}".strip().strip(",")

                # 7. Handle Negative Prompt additions / replace
                if "negative_replace" in updates and updates["negative_replace"] is not None:
                    params["negative"] = str(updates["negative_replace"]).strip()
                if "negative_prefix" in updates and updates["negative_prefix"]:
                    cur_neg = str(params.get("negative") or "")
                    params["negative"] = f"{updates['negative_prefix'].strip()}, {cur_neg}".strip().strip(",")
                if "negative_suffix" in updates and updates["negative_suffix"]:
                    cur_neg = str(params.get("negative") or "")
                    params["negative"] = f"{cur_neg}, {updates['negative_suffix'].strip()}".strip().strip(",")

                # 7b. Handle Workflow & img2img
                if "workflow" in updates and isinstance(updates["workflow"], dict):
                    item_copy["workflow"] = copy.deepcopy(updates["workflow"])
                if "img2img" in updates and updates["img2img"] is not None:
                    params["img2img"] = bool(updates["img2img"])
                if "ref_image" in updates and updates["ref_image"] is not None:
                    params["ref_image"] = str(updates["ref_image"]).strip()

                # 8. Handle Status Reset (e.g. mark done -> pending to re-run)
                if "status" in updates and updates["status"]:
                    item_copy["status"] = updates["status"]
                    if updates["status"] == "pending":
                        item_copy["completed"] = False

                item_copy["params"] = params
                normalized = self._normalize(item_copy, old=it, name=it.get("name"), queue_path=self.path)
                self._items[idx] = normalized
                updated_items.append(copy.deepcopy(normalized))

            if updated_items:
                self.save()
            return updated_items

    def remove(self, key: str) -> bool:
        """Remove EXACTLY ONE item matching key by id (preferred) or name. Prevents mass deletion."""
        if not key:
            return False
        with self._lock:
            self._check_reload()
            # 1. Exact match on id first
            for i, it in enumerate(self._items):
                if it.get("id") == key:
                    self._items.pop(i)
                    self.save()
                    return True
            # 2. Fallback match on name
            for i, it in enumerate(self._items):
                if it.get("name") == key:
                    self._items.pop(i)
                    self.save()
                    return True
            return False

    def clear(self, completed_only: bool = False) -> int:
        """Clear all or completed items from the queue and persist to disk."""
        with self._lock:
            self._check_reload()
            orig_len = len(self._items)
            if completed_only:
                self._items = [it for it in self._items if not it.get("completed")]
                removed = orig_len - len(self._items)
            else:
                removed = orig_len
                self._items = []
            self.save()
            return removed


class Settings:
    """Settings store backed by data/settings.json."""

    def __init__(self, queue_path: str):
        self.path = os.path.join(os.path.dirname(queue_path) or ".", "settings.json")
        self._lock = threading.RLock()
        self._data = copy.deepcopy(DEFAULT_SETTINGS)
        try:
            if os.path.exists(self.path):
                with open(self.path, "r", encoding="utf-8") as f:
                    saved = json.load(f)
                    for k, v in saved.items():
                        if k in ("default_workflow", "saved_workflows"):
                            self._data[k] = copy.deepcopy(v)
                        elif isinstance(v, dict) and isinstance(self._data.get(k), dict):
                            self._merge(self._data[k], v)
                        else:
                            self._data[k] = v
        except Exception:
            pass

    @staticmethod
    def _merge(target: Dict[str, Any], source: Dict[str, Any]):
        for k, v in source.items():
            if isinstance(v, dict) and isinstance(target.get(k), dict):
                Settings._merge(target[k], v)
            else:
                target[k] = v

    def get(self) -> Dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._data)

    def update(self, values: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            for k, v in values.items():
                if k in ("default_workflow", "saved_workflows"):
                    # Workflow DAG graphs must be replaced wholesale, not merged
                    self._data[k] = copy.deepcopy(v)
                elif k in self._data:
                    if isinstance(v, dict) and isinstance(self._data.get(k), dict):
                        self._merge(self._data[k], v)
                    else:
                        self._data[k] = v
                elif k in DEFAULT_SETTINGS:
                    self._data[k] = v
            folder = os.path.dirname(self.path) or "."
            os.makedirs(folder, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=folder, suffix=".tmp")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(self._data, f, indent=2, default=str)
                os.replace(tmp, self.path)
            except Exception:
                if os.path.exists(tmp):
                    try:
                        os.remove(tmp)
                    except OSError:
                        pass
                raise
            return copy.deepcopy(self._data)
