"""
Media Utilities for Native Video and Image Inputs.
Supports:
1. Native `input_video` / `video_url` blocks conforming to llama.cpp & multimodal LLMs (Qwen2.5-VL, LLaVA-OneVision, etc.).
2. Fallback keyframe extraction via ffmpeg if native video fails or for non-native endpoints.
3. Clean MIME type resolution and base64 / file URL generation.
"""

import io
import math
import os
import sys
import base64
import tempfile
import subprocess
from pathlib import Path
from typing import Dict, List, Optional, Tuple, Any


VIDEO_EXTENSIONS = {".mp4", ".mkv", ".webm", ".mov", ".avi", ".flv", ".m4v"}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".avif", ".bmp", ".gif"}


def is_video_file(file_path: str) -> bool:
    """Checks if a file has a video extension."""
    if not file_path:
        return False
    ext = Path(file_path).suffix.lower()
    return ext in VIDEO_EXTENSIONS


def is_image_file(file_path: str) -> bool:
    """Checks if a file has an image extension."""
    if not file_path:
        return False
    ext = Path(file_path).suffix.lower()
    return ext in IMAGE_EXTENSIONS


def get_video_mime(file_path: str) -> str:
    ext = Path(file_path).suffix.lower()
    if ext == ".mp4" or ext == ".m4v":
        return "video/mp4"
    if ext == ".webm":
        return "video/webm"
    if ext == ".mkv":
        return "video/x-matroska"
    if ext == ".mov":
        return "video/quicktime"
    if ext == ".avi":
        return "video/x-msvideo"
    return "video/mp4"


def get_image_mime(file_path: str) -> str:
    ext = Path(file_path).suffix.lower()
    if ext == ".png":
        return "image/png"
    if ext == ".webp":
        return "image/webp"
    if ext == ".avif":
        return "image/avif"
    if ext == ".gif":
        return "image/gif"
    return "image/jpeg"


def load_media_payload(file_path: str, max_video_size_mb: int = 40, max_image_dim: int = 1024) -> Optional[Dict[str, Any]]:
    """
    Constructs an API-ready multimodal payload for llama-server.
    For videos: creates a native `input_video` block (data URL or file:// URI).
    For images: creates an `image_url` block.
    """
    clean_path = file_path.replace("file://", "").strip()
    if not os.path.exists(clean_path):
        return None

    if is_video_file(clean_path):
        mime = get_video_mime(clean_path)
        file_size_mb = os.path.getsize(clean_path) / (1024 * 1024)

        # If file is reasonable in size (<= 40MB), pass as base64 data URL
        # Otherwise pass as direct absolute file:// URL (supported by llama-server with ffmpeg backend)
        if file_size_mb <= max_video_size_mb:
            try:
                with open(clean_path, "rb") as vf:
                    b64 = base64.b64encode(vf.read()).decode("ascii")
                    video_uri = f"data:{mime};base64,{b64}"
            except Exception as e:
                print(f"[Media] Failed reading video bytes, falling back to file:// URL: {e}")
                video_uri = f"file://{os.path.abspath(clean_path)}"
        else:
            video_uri = f"file://{os.path.abspath(clean_path)}"

        return {
            "type": "video",
            "native_block": {
                "type": "input_video",
                "input_video": {
                    "url": video_uri
                }
            },
            "file_path": clean_path,
            "video_uri": video_uri
        }

    # Image file
    mime = get_image_mime(clean_path)
    try:
        raw_bytes = None
        if max_image_dim and max_image_dim > 0:
            try:
                from PIL import Image
                with Image.open(clean_path) as img:
                    max_side = max(img.width, img.height)
                    if max_side > max_image_dim:
                        factor = math.ceil(max_side / max_image_dim)
                        new_w = max(1, img.width // factor)
                        new_h = max(1, img.height // factor)
                        img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
                        buf = io.BytesIO()
                        has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
                        if has_alpha:
                            img.save(buf, format="PNG", optimize=True)
                            mime = "image/png"
                        else:
                            if img.mode != "RGB":
                                img = img.convert("RGB")
                            img.save(buf, format="JPEG", quality=88, optimize=True)
                            mime = "image/jpeg"
                        raw_bytes = buf.getvalue()
            except Exception as resize_err:
                print(f"[Media] Image resize skipped, using original: {resize_err}")

        if raw_bytes is None:
            with open(clean_path, "rb") as img_f:
                raw_bytes = img_f.read()

        b64 = base64.b64encode(raw_bytes).decode("ascii")
        data_url = f"data:{mime};base64,{b64}"
        return {
            "type": "image",
            "native_block": {
                "type": "image_url",
                "image_url": {
                    "url": data_url
                }
            },
            "data_url": data_url
        }
    except Exception as e:
        print(f"[Media] Failed loading image: {e}")
        return None


def extract_fallback_keyframes(video_path: str, max_frames: int = 4) -> List[Dict[str, Any]]:
    """
    Fallback: extracts keyframes if a model/server doesn't support the native input_video block.
    """
    clean_path = video_path.replace("file://", "").strip()
    if not os.path.exists(clean_path):
        return []

    try:
        # Get duration
        cmd = ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", clean_path]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
        dur = float(res.stdout.strip()) if res.stdout.strip() else 5.0
    except Exception:
        dur = 5.0

    step = dur / (max_frames + 1)
    timestamps = [step * (i + 1) for i in range(max_frames)]
    frames = []
    tmp_dir = tempfile.gettempdir()

    for idx, ts in enumerate(timestamps):
        out_jpg = os.path.join(tmp_dir, f"cg_vkf_{os.getpid()}_{idx}_{int(ts*100)}.jpg")
        try:
            cmd = ["ffmpeg", "-y", "-ss", str(ts), "-i", clean_path, "-vframes", "1", "-vf", "scale='min(1024,iw)':-2", "-q:v", "3", out_jpg]
            subprocess.run(cmd, capture_output=True, check=True, timeout=15)
            if os.path.exists(out_jpg) and os.path.getsize(out_jpg) > 0:
                with open(out_jpg, "rb") as f:
                    b64 = base64.b64encode(f.read()).decode("ascii")
                    frames.append({
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:image/jpeg;base64,{b64}"
                        }
                    })
        except Exception:
            pass
        finally:
            if os.path.exists(out_jpg):
                try:
                    os.remove(out_jpg)
                except Exception:
                    pass

    return frames


def detect_ext_from_bytes(data: bytes, fallback_mime: str = "") -> str:
    """Detects image/video extension from magic bytes, falling back to MIME subtype."""
    if len(data) >= 8 and data[:4] == b"\x89PNG":
        return ".png"
    if len(data) >= 3 and data[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    if len(data) >= 12 and data[4:8] == b"ftyp":
        brand = data[8:12]
        if brand in (b"avif", b"avis", b"mif1"):
            return ".avif"
        return ".mp4"
    if len(data) >= 6 and data[:6] in (b"GIF87a", b"GIF89a"):
        return ".gif"
    if fallback_mime:
        sub = fallback_mime.split("/")[-1].split(";")[0].strip().lower()
        if sub == "jpeg":
            return ".jpg"
        if sub in ("png", "webp", "avif", "gif", "bmp", "mp4", "webm", "mkv"):
            return f".{sub}"
    return ".png"


def _resolve_local_media_path(ref: str) -> str:
    if not ref or not isinstance(ref, str):
        return ""
    s = ref.strip()
    if s.startswith("file://"):
        from urllib.parse import urlparse, unquote
        parsed = urlparse(s)
        return unquote(parsed.path)
    return s


def externalize_media_ref(ref: str, media_dir: Path, prefix: str = "seed") -> Tuple[str, bool]:
    """
    Ensures a media reference is stored as an external file on disk (never base64).
    Also promotes temporary clipboard files (/tmp) into media_dir so they persist.
    Returns (resolved_path, changed).
    """
    import hashlib
    import re
    import shutil

    if not ref or not isinstance(ref, str):
        return "", False
    s = ref.strip()
    if not s:
        return "", False

    if s.startswith("data:"):
        m = re.match(r"^data:([^;]+);base64,(.*)$", s, flags=re.DOTALL)
        if m:
            mime = m.group(1).strip().lower()
            b64_payload = m.group(2).strip()
            try:
                raw = base64.b64decode(b64_payload)
                digest = hashlib.sha256(raw).hexdigest()[:16]
                ext = detect_ext_from_bytes(raw, mime)
                media_dir.mkdir(parents=True, exist_ok=True)
                out_path = media_dir / f"{prefix}_{digest}{ext}"
                if not out_path.exists():
                    with open(out_path, "wb") as f:
                        f.write(raw)
                return str(out_path), True
            except Exception as e:
                print(f"[Media] Failed to externalize base64 media: {e}")
                return s, False

    local_p = _resolve_local_media_path(s)
    tmp_root = os.path.abspath(tempfile.gettempdir())
    if local_p and os.path.exists(local_p):
        abs_p = os.path.abspath(local_p)
        if abs_p.startswith(tmp_root + os.sep):
            try:
                with open(abs_p, "rb") as f:
                    raw = f.read()
                digest = hashlib.sha256(raw).hexdigest()[:16]
                ext = Path(abs_p).suffix.lower() or detect_ext_from_bytes(raw)
                media_dir.mkdir(parents=True, exist_ok=True)
                out_path = media_dir / f"{prefix}_{digest}{ext}"
                if not out_path.exists():
                    shutil.copy2(abs_p, out_path)
                return str(out_path), True
            except Exception as e:
                print(f"[Media] Failed to persist temp media file: {e}")

    return local_p, (local_p != s)


def parse_media_refs_arg(raw_arg: str) -> List[str]:
    """Parses either a single path/URI or a JSON-encoded list of paths/URIs."""
    import json

    if not raw_arg or not isinstance(raw_arg, str):
        return []
    s = raw_arg.strip()
    if not s:
        return []

    items: List[str] = []
    if s.startswith("["):
        try:
            parsed = json.loads(s)
            if isinstance(parsed, list):
                items = [str(x).strip() for x in parsed if isinstance(x, str) and x.strip()]
        except Exception:
            items = [s]
    else:
        items = [s]

    seen = set()
    deduped: List[str] = []
    for item in items:
        resolved = _resolve_local_media_path(item)
        if resolved and resolved not in seen:
            seen.add(resolved)
            deduped.append(resolved)
    return deduped


def externalize_character_media(char_data: Dict[str, Any], media_dir: Path) -> Tuple[Dict[str, Any], bool]:
    """
    Normalizes visual_seed_images / visual_seed_image / avatar on a character dict
    and extracts any base64 or /tmp media onto disk under media_dir.
    Returns (char_data, changed).
    """
    if not isinstance(char_data, dict):
        return char_data, False

    changed = False
    collected: List[str] = []

    raw_list = char_data.get("visual_seed_images")
    if isinstance(raw_list, list):
        for entry in raw_list:
            if isinstance(entry, str) and entry.strip():
                collected.append(entry.strip())

    single_seed = char_data.get("visual_seed_image")
    if isinstance(single_seed, str) and single_seed.strip():
        if single_seed.strip() not in collected:
            collected.insert(0, single_seed.strip())

    ext_list: List[str] = []
    seen = set()
    for ref in collected:
        ext_path, ref_changed = externalize_media_ref(ref, media_dir, prefix="seed")
        if ref_changed:
            changed = True
        if ext_path and ext_path not in seen:
            seen.add(ext_path)
            ext_list.append(ext_path)

    if ext_list:
        if char_data.get("visual_seed_images") != ext_list:
            char_data["visual_seed_images"] = ext_list
            changed = True
        if char_data.get("visual_seed_image") != ext_list[0]:
            char_data["visual_seed_image"] = ext_list[0]
            changed = True

    avatar = char_data.get("avatar")
    if isinstance(avatar, str) and avatar.strip():
        ext_avatar, av_changed = externalize_media_ref(avatar.strip(), media_dir, prefix="avatar")
        if av_changed:
            char_data["avatar"] = ext_avatar
            changed = True

    return char_data, changed
