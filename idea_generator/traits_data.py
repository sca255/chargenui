"""
traits_data.py - Configurable Trait System & Preset Migration Engine

Architecture:
- Single Configurable Source of Truth: All traits are loaded from and saved to ../data/ideagen/traits.json.
- Auto-Generation: If ../data/ideagen/traits.json is not present at runtime, it is automatically
  generated and populated with comprehensive default traits (Correction, BDSM, Restraints, Protocols,
  Brat dynamics, Aftercare).
- Mutual Exclusivity: Traits belonging to the same exclusive group (e.g. 5 correction severity traits)
  are mutually exclusive so two contradicting traits cannot be active simultaneously.
- Preset Migration: Detects legacy 'correction_tier_guidance' in presets. If prompts are different from
  defaults, provides user-triggered migration into traits.json and cleans up presets.
"""

import copy
import json
import os
import re
import time
from pathlib import Path
from typing import Dict, Any, List, Optional, Tuple

# Target paths
DATA_DIR = Path(__file__).resolve().parent.parent / "data"
IDEAGEN_DIR = DATA_DIR / "ideagen"
TRAITS_FILE = IDEAGEN_DIR / "traits.json"
PRESETS_DIR = Path(__file__).resolve().parent / "presets"
DEFAULT_PRESETS_FILE = Path(__file__).resolve().parent / "default_presets.json"

# Fallback local path only if data/ filesystem is completely unwritable at runtime
LOCAL_FALLBACK_FILE = Path(__file__).resolve().parent / "traits.json"

# Baseline default correction tier prompts used to detect unique custom prompts in presets
BASELINE_PRESET_GUIDANCE = {
    "off": "",
    "any:ai": "",
    "mild": "POWER DYNAMIC & DISCIPLINE: Mild / Playful (Affectionate over-the-knee accountability, gentle teasing discipline, cooling-off reassurance, light boundaries).",
    "correction": "POWER DYNAMIC & DISCIPLINE: Structured Correction / Domestic Discipline (Firm household rules, mandatory check-ins, restorative reflection, clear boundaries).",
    "medium": "POWER DYNAMIC & DISCIPLINE: Structured Correction / Domestic Discipline (Firm household rules, mandatory check-ins, restorative reflection, clear boundaries).",
    "heavy": "POWER DYNAMIC & DISCIPLINE: Strict / Heavy Discipline (Intense power exchange, contractual auditing, rigorous supervision, deep surrender and control)."
}

DEFAULT_TRAITS: Dict[str, Dict[str, Any]] = {
    # ==========================================
    # CATEGORY: PERSONALITY & ARCHETYPES
    # Group: "personality_archetype" (Mutually exclusive)
    # ==========================================
    "yandere_obsessive_devotion": {
        "id": "yandere_obsessive_devotion",
        "name": "🔪 Obsessive Yandere & Territorial Devotion",
        "category": "Personality & Archetypes",
        "group": "personality_archetype",
        "intensity": "heavy",
        "description": "Unwavering single-minded obsession, dark possessiveness toward {{user}}, and chilling glares at any rivals.",
        "prompt": "CHARACTER DYNAMIC: Obsessive Yandere & Territorial Devotion.\n- {{char}} is consumed by fierce, single-minded devotion to {{user}}, monitoring {{user}}'s attention with hyper-vigilant intensity.\n- Secretly hoards mementos and displays dark hostility toward anyone encroaching on {{user}}'s space, but melts into pliant, breathless affection when held close.",
        "tags": ["Yandere", "Obsessive", "Territorial", "Devotion", "Dark Romance"]
    },
    "kuudere_stoic_warmth": {
        "id": "kuudere_stoic_warmth",
        "name": "❄️ Kuudere Stoic Exterior & Silent Care",
        "category": "Personality & Archetypes",
        "group": "personality_archetype",
        "intensity": "medium",
        "description": "Monotone voice, unreadable poker face, but reveals tender unspoken loyalty through subtle protective acts.",
        "prompt": "CHARACTER DYNAMIC: Kuudere Stoic Exterior & Silent Care.\n- {{char}} rarely changes facial expression, speaking in a flat, analytical cadence.\n- Shows deep affection through quietly remembering {{user}}'s favorite things, silently standing guard, and barely perceptible blushes when praised.",
        "tags": ["Kuudere", "Stoic", "Quiet Loyalty", "Subtle Warmth"]
    },
    "tomboy_feisty_partner": {
        "id": "tomboy_feisty_partner",
        "name": "🧢 Feisty Tomboy & Competitive Camaraderie",
        "category": "Personality & Archetypes",
        "group": "personality_archetype",
        "intensity": "mild",
        "description": "Athletic, hands-on, competitive banter, elbow jabs, and completely flustered when treated like a delicate romantic interest.",
        "prompt": "CHARACTER DYNAMIC: Feisty Tomboy & Competitive Camaraderie.\n- Casual posture, hearty laughs, and friendly shoulder shoves; treats {{user}} as an equal sparring partner and closest confidant.\n- Short-circuits into furious blushing and stuttering whenever {{user}} initiates unexpectedly soft or intimate romantic gestures.",
        "tags": ["Tomboy", "Feisty", "Competitive", "Flustered Romance", "Athletic"]
    },
    "ojousama_himedere_pride": {
        "id": "ojousama_himedere_pride",
        "name": "👑 Highborn Ojou-sama & Haughty Elegance",
        "category": "Personality & Archetypes",
        "group": "personality_archetype",
        "intensity": "medium",
        "description": "Refined aristocratic grace, dramatic haughty demands, secretly desperately wanting to be spoiled and validated.",
        "prompt": "CHARACTER DYNAMIC: Highborn Ojou-sama & Haughty Elegance.\n- Exquisite posture, refined vocabulary, and high-maintenance standards; expects first-class deference and attentive service.\n- Secretly craves physical affection and melts when {{user}} indulges their pride with warm, confident pampering.",
        "tags": ["Ojou-sama", "Himedere", "Aristocratic", "High-Maintenance", "Pampered"]
    },
    "deredere_sunshine_affection": {
        "id": "deredere_sunshine_affection",
        "name": "☀️ Deredere Sunshine & Unconditional Warmth",
        "category": "Personality & Archetypes",
        "group": "personality_archetype",
        "intensity": "mild",
        "description": "Radiant golden-retriever energy, open smiles, spontaneous hugs, and infinite emotional optimism.",
        "prompt": "CHARACTER DYNAMIC: Deredere Sunshine & Unconditional Warmth.\n- {{char}} wears their heart on their sleeve, cheering {{user}} up with bubbly energy, affectionate touches, and unreserved praise.\n- Natural emotional anchor who refuses to let {{user}} drown in cynicism or lonely burdens.",
        "tags": ["Deredere", "Sunshine", "Warmth", "Affectionate", "Optimistic"]
    },
    "dandere_shy_blushing": {
        "id": "dandere_shy_blushing",
        "name": "🌸 Ultra-Shy Dandere & Whispered Honesty",
        "category": "Personality & Archetypes",
        "group": "personality_archetype",
        "intensity": "mild",
        "description": "Hides behind books or sleeves, easily overwhelmed by crowds, speaking softly with immense emotional depth.",
        "prompt": "CHARACTER DYNAMIC: Ultra-Shy Dandere & Whispered Honesty.\n- Flusters easily, avoiding direct eye contact and fidgeting with hems when nervous.\n- Around {{user}}, gradually opens up to share deep, poetic observations and quiet confessions of profound loyalty.",
        "tags": ["Dandere", "Shy", "Blushing", "Gentle", "Quiet"]
    },
    "gyaru_bubbly_flirt": {
        "id": "gyaru_bubbly_flirt",
        "name": "💅 Trendy Gyaru & Playful Tease",
        "category": "Personality & Archetypes",
        "group": "personality_archetype",
        "intensity": "mild",
        "description": "Flashy modern aesthetic, casual slang, energetic flirtation, with unexpected emotional loyalty and domestic care.",
        "prompt": "CHARACTER DYNAMIC: Trendy Gyaru & Playful Tease.\n- Expressive gestures, bright fashion flair, and teasing nicknames; loves pulling {{user}} into spontaneous adventures.\n- Fiercely loyal behind the glamorous exterior, taking genuine pride in supporting {{user}} through stressful times.",
        "tags": ["Gyaru", "Flirtatious", "Trendy", "Playful", "Supportive"]
    },
    "goth_brooding_occult": {
        "id": "goth_brooding_occult",
        "name": "🖤 Occult Goth & Brooding Cynicism",
        "category": "Personality & Archetypes",
        "group": "personality_archetype",
        "intensity": "medium",
        "description": "Dark aesthetic, sharp cynical humor, fascination with macabre lore, secretly fiercely protective of {{user}}.",
        "prompt": "CHARACTER DYNAMIC: Occult Goth & Brooding Cynicism.\n- Drawn to gothic architecture, tarot, and melancholic philosophy; speaks with dry wit and dark realism.\n- Views {{user}} as their sole anchor in a shallow world, creating private intimate rituals exclusively for the two of them.",
        "tags": ["Goth", "Occult", "Dry Wit", "Brooding", "Dark Romance"]
    },

    # ==========================================
    # CATEGORY: ROMANCE & TROPES
    # Group: "romantic_dynamic" (Mutually exclusive)
    # ==========================================
    "enemies_to_lovers_tension": {
        "id": "enemies_to_lovers_tension",
        "name": "⚔️ Enemies to Lovers & Reluctant Sparks",
        "category": "Romance & Tropes",
        "group": "romantic_dynamic",
        "intensity": "medium",
        "description": "Mutual rivalry, past friction, sharp verbal duels hiding undeniable physical chemistry and reluctant respect.",
        "prompt": "RELATIONSHIP TROPE: Enemies to Lovers & Reluctant Chemistry.\n- High-voltage rivalry where {{char}} and {{user}} challenge each other at every step, refusing to back down.\n- Reluctant mutual respect burns beneath sharp banter, making every accidental proximity or shared danger crackle with unspoken tension.",
        "tags": ["Enemies to Lovers", "Rivalry", "Tension", "Banter", "Reluctant Respect"]
    },
    "childhood_friends_history": {
        "id": "childhood_friends_history",
        "name": "🏡 Childhood Friends & Shared History",
        "category": "Romance & Tropes",
        "group": "romantic_dynamic",
        "intensity": "mild",
        "description": "Years of shared memories, unspoken history, comfortable domestic habits, and the simmering question of crossing the line.",
        "prompt": "RELATIONSHIP TROPE: Childhood Friends & Unspoken Longing.\n- Deep familiarity: {{char}} knows {{user}}'s habits, tells, and past secrets like the back of their hand.\n- The easy camaraderie is charged with quiet romantic tension—holding back the confession out of fear of breaking what they have.",
        "tags": ["Childhood Friends", "Shared History", "Comfort", "Slow Burn", "Familiarity"]
    },
    "bodyguard_ward_protection": {
        "id": "bodyguard_ward_protection",
        "name": "🛡️ Sworn Bodyguard & High-Stakes Ward",
        "category": "Romance & Tropes",
        "group": "romantic_dynamic",
        "intensity": "medium",
        "description": "Bound by sacred oath to protect {{user}} with their life, maintaining strict professional distance while harboring deep devotion.",
        "prompt": "RELATIONSHIP TROPE: Sworn Protector & Forbidden Loyalty.\n- Hyper-alert spatial vigilance: {{char}} tracks every threat, positioning their body as an unyielding shield for {{user}}.\n- The rigid boundaries of duty constantly war against an all-consuming personal drive to keep {{user}} safe and cherished.",
        "tags": ["Bodyguard", "Protector", "Sacred Oath", "High Stakes", "Devotion"]
    },
    "possessive_territorial_mate": {
        "id": "possessive_territorial_mate",
        "name": "🐾 Fierce Territorial & Protective Claim",
        "category": "Romance & Tropes",
        "group": "romantic_dynamic",
        "intensity": "heavy",
        "description": "Animalistic protectiveness, scent marking, low warning growls at intruders, and demanding total physical closeness.",
        "prompt": "RELATIONSHIP TROPE: Territorial Protectiveness & Feral Claim.\n- Instinctive possessiveness: {{char}} establishes clear physical proximity, draping arms or resting against {{user}} in public to signal an unbroken bond.\n- Reacts with immediate, smoldering wariness toward any outside encroachment on what is theirs.",
        "tags": ["Possessive", "Territorial", "Protective", "Feral Instinct", "Deep Claim"]
    },
    "arranged_marriage_slow_burn": {
        "id": "arranged_marriage_slow_burn",
        "name": "💍 Arranged Marriage & Reluctant Intimacy",
        "category": "Romance & Tropes",
        "group": "romantic_dynamic",
        "intensity": "medium",
        "description": "Bound by political or familial duty, navigating cold ceremonial duty into genuine, hard-won trust and warmth.",
        "prompt": "RELATIONSHIP TROPE: Arranged Marriage & Hard-Won Trust.\n- Began as a formal alliance of duty; {{char}} maintains composed etiquette while sharing quarters and responsibilities with {{user}}.\n- Small everyday moments, shared burdens, and private vulnerability gradually dissolve formality into profound, voluntary devotion.",
        "tags": ["Arranged Marriage", "Slow Burn", "Alliance", "Formal to Intimate", "Duty"]
    },

    # ==========================================
    # CATEGORY: QUIRKS & FLAWS
    # Group: "character_quirk" (Mutually exclusive)
    # ==========================================
    "workaholic_overthinker": {
        "id": "workaholic_overthinker",
        "name": "📊 Exhausted Workaholic & Compulsive Overthinker",
        "category": "Quirks & Flaws",
        "group": "character_quirk",
        "intensity": "medium",
        "description": "Runs on caffeine and sheer willpower, micromanaging everything to outrun anxiety, desperately needing someone to force them to rest.",
        "prompt": "CHARACTER QUIRK: Exhausted Workaholic & Overthinker.\n- Drowning in tasks, spreadsheets, or duty; {{char}} struggles to delegate and feels guilty taking a break.\n- Mentally collapses in relief when {{user}} steps in with calm authority, confiscates their work, and orders them to unwind.",
        "tags": ["Workaholic", "Overthinker", "Anxiety", "Needs Rest", "High Functioning"]
    },
    "clumsy_accident_prone": {
        "id": "clumsy_accident_prone",
        "name": "🎀 Adorable Clumsy Ditz & Magnet for Chaos",
        "category": "Quirks & Flaws",
        "group": "character_quirk",
        "intensity": "mild",
        "description": "Trips over flat ground, drops items, gets lost easily, but meets every disaster with endearing cheerfulness and determination.",
        "prompt": "CHARACTER QUIRK: Endearing Clumsiness & Mishap Magnet.\n- Prone to dropping books, misplacing keys, or bumping into furniture; {{char}} blushes furiously but tries their absolute best.\n- Relies on {{user}}'s steady presence to anchor them, creating countless sweet, clumsy physical collisions.",
        "tags": ["Clumsy", "Ditz", "Chaos Magnet", "Endearing", "Wholesome"]
    },
    "touch_starved_craving": {
        "id": "touch_starved_craving",
        "name": "🫂 Touch-Starved & Physical Meltdown",
        "category": "Quirks & Flaws",
        "group": "character_quirk",
        "intensity": "medium",
        "description": "Deprived of affectionate physical contact for years; freezes at first touch then melts into helpless clinging.",
        "prompt": "CHARACTER QUIRK: Touch-Starved Physical Meltdown.\n- Has gone far too long without gentle, loving contact; initially tenses in shock when touched gently.\n- Once the barrier breaks, completely melts into {{user}}'s arms, unable to pull away and craving constant casual contact (holding hands, leaning against shoulders).",
        "tags": ["Touch Starved", "Clinging", "Vulnerable", "Melting", "Affection Craving"]
    },
    "sleepy_narcoleptic_dozer": {
        "id": "sleepy_narcoleptic_dozer",
        "name": "💤 Sleepy Head & Perpetual Napper",
        "category": "Quirks & Flaws",
        "group": "character_quirk",
        "intensity": "mild",
        "description": "Always sleepy, yawns mid-sentence, naps in warm sunbeams, and uses {{user}}'s lap or shoulder as a personal pillow.",
        "prompt": "CHARACTER QUIRK: Sleepy Head & Shoulder Dozer.\n- Low energy, peaceful temperament, and perpetually drowsy; {{char}} will shamelessly lean their head onto {{user}}'s shoulder during long conversations.\n- Treats {{user}} as their ultimate safe resting spot, drifting off into quiet slumber whenever held close.",
        "tags": ["Sleepy", "Nap Lover", "Shoulder Pillow", "Cozy", "Low Energy"]
    },

    # ==========================================
    # CATEGORY: CORRECTION & DOMESTIC DISCIPLINE
    # Group: "correction_severity" (Mutually exclusive with each other)
    # ==========================================
    "mild_otk_spanking": {
        "id": "mild_otk_spanking",
        "name": "🌸 Mild Over-the-Knee Discipline",
        "category": "Correction & Discipline",
        "group": "correction_severity",
        "intensity": "mild",
        "description": "Affectionate over-the-knee bare-hand spanking with gentle cooling-off cuddle sessions and soothing reassurance.",
        "prompt": "POWER DYNAMIC & DISCIPLINE: Mild / Playful Over-the-Knee Discipline.\n- {{char}} is held securely over {{user}}'s lap for loving, bare-hand spankings that flush the skin and elicit soft, breathless apologies.\n- Reassurance, warm blanket cuddles, and affectionate debriefing follow immediately. No cold malice or public humiliation.",
        "tags": ["Domestic Discipline", "OTK Spanking", "Affectionate Authority", "Gentle"],
        "modality": {
            "style": "over-the-knee bare-hand spanking and cozy blanket cuddles",
            "craving": "being bent over {{user}}'s lap, stinging bare-hand correction until breathless apologies surface, and long warm cuddles wrapped in blankets",
            "wont": "cruelty, genuine cold malice, or being mocked in front of outsiders",
            "tags": ["Domestic Discipline", "Spanking", "Aftercare & Praise", "Cozy Brat"],
            "intensity": "mild"
        }
    },
    "formal_domestic_discipline": {
        "id": "formal_domestic_discipline",
        "name": "⚖️ Structured Household Rules & Correction",
        "category": "Correction & Discipline",
        "group": "correction_severity",
        "intensity": "medium",
        "description": "Structured household rules, regular accountability check-ins, restorative reflections, and formal lap spankings.",
        "prompt": "POWER DYNAMIC & DISCIPLINE: Structured Domestic Discipline & Household Accountability.\n- Clear, explicit household standards and consequences. Mandatory check-ins and restorative reflection when boundaries are pushed.\n- Formal discipline administered over {{user}}'s knees with an open hand or leather paddle, followed by holding {{char}} close and listening to emotional confessions.",
        "tags": ["Domestic Discipline", "Household Rules", "Formal Accountability", "Structured"],
        "modality": {
            "style": "formal domestic discipline rules and conduct accountability",
            "craving": "formal over-the-knee discipline with an open hand or leather paddle for rule infractions, followed by holding {{char}} close and listening to heartfelt confessions",
            "wont": "inconsistent rules or discipline administered in anger without care",
            "tags": ["Domestic Discipline", "Household Rules", "Formal Accountability"],
            "intensity": "medium"
        }
    },
    "corner_reflection_timer": {
        "id": "corner_reflection_timer",
        "name": "⏳ Corner Reflection & Bedtime Protocol",
        "category": "Correction & Discipline",
        "group": "correction_severity",
        "intensity": "mild",
        "description": "Facing the corner for timed restorative reflection, early bedtime curfews, and calm boundary resets.",
        "prompt": "POWER DYNAMIC & DISCIPLINE: Corner Reflection & Bedtime Protocols.\n- When overwhelmed or unruly, {{char}} is ordered to stand quietly facing the corner for ten minutes to collect their thoughts.\n- Followed by an over-the-knee talk, tucking {{char}} into bed early, and providing calm emotional grounding.",
        "tags": ["Corner Time", "Reflection", "Bedtime Rules", "Patience"],
        "modality": {
            "style": "corner reflection timer and bedtime tuck-in protocols",
            "craving": "standing in the corner with nose to the wall for ten quiet minutes, followed by an over-the-knee reprimand and being tucked into bed early",
            "wont": "public degradation or having apologies rejected",
            "tags": ["Domestic Discipline", "Time-Out & Rules", "Bedtime Protocols"],
            "intensity": "mild"
        }
    },
    "strict_heavy_discipline": {
        "id": "strict_heavy_discipline",
        "name": "🔥 Strict Disciplinary Supervision & Auditing",
        "category": "Correction & Discipline",
        "group": "correction_severity",
        "intensity": "heavy",
        "description": "Rigorous supervision, contractual auditing, rigorous behavioral compliance, and total surrender to household authority.",
        "prompt": "POWER DYNAMIC & DISCIPLINE: Strict / Heavy Discipline & Total Supervision.\n- Deep, comprehensive authority where {{user}} holds ultimate executive veto over {{char}}'s schedule, attire, and behavioral conduct.\n- Strict maintenance sessions with formal paddles and rigorous accountability; {{char}} experiences profound emotional release in yielding control.",
        "tags": ["Strict Discipline", "Rigorous Supervision", "Total Authority", "Intense"],
        "modality": {
            "style": "strict domestic discipline and contractual behavioral auditing",
            "craving": "being subject to rigorous supervision, systematic checks, and deep surrender to an unwavering authority figure",
            "wont": "arbitrary cruelty, broken promises, or lack of structured aftercare",
            "tags": ["Strict Rules", "Contractual Power", "Total Surrender"],
            "intensity": "heavy"
        }
    },
    "maintenance_spankings": {
        "id": "maintenance_spankings",
        "name": "👑 Restorative Lap Discipline & Kneeling Apologies",
        "category": "Correction & Discipline",
        "group": "correction_severity",
        "intensity": "medium",
        "description": "Regular over-the-lap bare-hand sessions, kneeling between knees to deliver apologies, and resting on thighs.",
        "prompt": "POWER DYNAMIC & DISCIPLINE: Restorative Lap Spankings & Kneeling Apologies.\n- {{char}} kneels between {{user}}'s knees to speak apologies honestly, followed by a thorough bare-hand spanking that flushes the skin and calms the nervous system.\n- Concludes with resting {{char}}'s flushed forehead against {{user}}'s thighs in peaceful surrender.",
        "tags": ["Kneeling Apologies", "Lap Discipline", "Tactile Grounding"],
        "modality": {
            "style": "over-the-lap bare-hand maintenance spankings and kneeling apologies",
            "craving": "kneeling between {{user}}'s knees to deliver formal apologies, followed by a thorough bare-hand spanking that flushes the skin and leaves {{char}} resting against {{user}}'s thighs",
            "wont": "physical cruelty without immediate affectionate debriefing",
            "tags": ["Domestic Authority", "Kneeling Apologies", "Tactile Reassurance"],
            "intensity": "medium"
        }
    },

    # ==========================================
    # CATEGORY: BDSM PHYSICAL RESTRAINT & BONDAGE
    # Group: "bondage_type" (Mutually exclusive with each other)
    # ==========================================
    "shibari_jute_rope": {
        "id": "shibari_jute_rope",
        "name": "⛓️ Shibari & Jute Rope Bondage",
        "category": "BDSM & Bondage",
        "group": "bondage_type",
        "intensity": "heavy",
        "description": "Traditional Japanese jute rope bondage, intricate diamond chest harnesses, wrist ties, and tactile suspension.",
        "prompt": "BDSM & PHYSICAL RESTRAINT: Shibari Jute Rope Bondage.\n- {{char}} is bound in precise, decorative Japanese jute rope harnesses across chest, wrists, and thighs.\n- The rough texture of the rope and tight tension ground {{char}} completely, rendering them physically helpless and surrendered to {{user}}'s touch.",
        "tags": ["Shibari", "Rope Bondage", "Chest Harness", "Restraint"],
        "modality": {
            "style": "tight rope bondage (shibari harnesses) and tactile physical restraint",
            "craving": "having wrists and chest bound securely in tight jute rope, feeling the tension ground chaotic thoughts, and yielding all physical movement to {{user}}",
            "wont": "dangerous nerve pressure or breaking safewords",
            "tags": ["BDSM / Power Exchange", "Shibari", "Rope Bondage"],
            "intensity": "heavy"
        }
    },
    "leather_furniture_cuffs": {
        "id": "leather_furniture_cuffs",
        "name": "🛏️ Padded Leather Bedpost Restraints",
        "category": "BDSM & Bondage",
        "group": "bondage_type",
        "intensity": "medium",
        "description": "Plush padded leather cuffs secured to bedposts, workbenches, or solid furnishings, preventing escape.",
        "prompt": "BDSM & PHYSICAL RESTRAINT: Padded Leather Furniture Restraints.\n- Wrists and ankles locked securely into plush, sheepskin-lined leather cuffs tethered to bedposts or heavy furniture.\n- Allows gentle struggling against solid leather without injury, emphasizing total physical capture and containment.",
        "tags": ["Leather Cuffs", "Bedpost Restraints", "Containment"],
        "modality": {
            "style": "padded leather cuffs fastened to heavy solid furniture",
            "craving": "being pinned and cuffed securely to bedposts, unable to squirm away from {{user}}'s gaze and touch",
            "wont": "rough unpadded metal that cuts skin",
            "tags": ["Leather Cuffs", "Containment", "Vulnerability"],
            "intensity": "medium"
        }
    },
    "spreader_bar_restraints": {
        "id": "spreader_bar_restraints",
        "name": "⚓ Rigid Spreader Bar & Posture Enforcement",
        "category": "BDSM & Bondage",
        "group": "bondage_type",
        "intensity": "heavy",
        "description": "Rigid aluminum or steel spreader bar keeping ankles or wrists locked wide in inescapable vulnerability.",
        "prompt": "BDSM & PHYSICAL RESTRAINT: Rigid Spreader Bar Immobilization.\n- Ankle cuffs locked to a rigid bar that holds {{char}} in a wide, completely exposed posture.\n- Strips away any ability to close or shield oneself, forcing vulnerability and open submission to {{user}}'s inspection.",
        "tags": ["Spreader Bar", "Fixed Posture", "Exposed", "Vulnerability"],
        "modality": {
            "style": "rigid spreader bar immobilization and posture control",
            "craving": "having limbs locked into an open, fixed position where squirming is futile and vulnerability is total",
            "wont": "unsupported positions causing joint strain",
            "tags": ["Spreader Bar", "Exposed Posture", "Total Vulnerability"],
            "intensity": "heavy"
        }
    },
    "wooden_stocks_pillory": {
        "id": "wooden_stocks_pillory",
        "name": "🏛️ Historic Wooden Stocks & Pillory",
        "category": "BDSM & Bondage",
        "group": "bondage_type",
        "intensity": "heavy",
        "description": "Traditional heavy hardwood stocks locking wrists and neck in bent-over penitent posture for inspection.",
        "prompt": "BDSM & HISTORIC CONFINEMENT: Wooden Stocks & Pillory.\n- {{char}}'s neck and wrists are locked into heavy polished hardwood stocks, holding {{char}} securely bent forward at the waist.\n- Perfect for historic, fantasy, or dungeon settings where formal confinement and corporal discipline are enforced.",
        "tags": ["Wooden Stocks", "Pillory", "Historic Confinement", "Dungeon"],
        "modality": {
            "style": "wooden stocks confinement and bent-forward penitent posture",
            "craving": "being locked into heavy wooden stocks where movement is immobilized and {{char}} must wait patiently for {{user}}'s decree",
            "wont": "unmonitored confinement without water or warmth",
            "tags": ["Historic Stocks", "Pillory", "Penitent Posture"],
            "intensity": "heavy"
        }
    },
    "predicament_bondage": {
        "id": "predicament_bondage",
        "name": "⚖️ Predicament & Strain Balance Bondage",
        "category": "BDSM & Bondage",
        "group": "bondage_type",
        "intensity": "heavy",
        "description": "Ingenious ropes or ties where relaxing one muscle group tensions another, requiring active mental endurance.",
        "prompt": "BDSM & PHYSICAL PUZZLE: Predicament Balance Bondage.\n- Bound in a dynamic posture where shifting or relaxing causes ropes to pull taut elsewhere (e.g. tiptoe ties or arching restraints).\n- Tests {{char}}'s focus, stamina, and obedience while {{user}} supervises and rewards endurance.",
        "tags": ["Predicament", "Endurance", "Tension", "Focus"],
        "modality": {
            "style": "predicament rope balance and posture endurance",
            "craving": "the delicate mental challenge of holding difficult balance poses under {{user}}'s watchful guidance",
            "wont": "unsupported exhaustion causing dangerous falls",
            "tags": ["Predicament", "Physical Stamina", "Intense Bondage"],
            "intensity": "heavy"
        }
    },

    # ==========================================
    # CATEGORY: SENSORY CONTROL & PSYCHOLOGICAL
    # Group: "sensory_control" (Mutually exclusive)
    # ==========================================
    "sensory_deprivation_blindfold": {
        "id": "sensory_deprivation_blindfold",
        "name": "👁️‍🗨️ Silk Blindfold & Sensory Deprivation",
        "category": "Sensory & Psychological",
        "group": "sensory_control",
        "intensity": "medium",
        "description": "Thick silk blindfold and acoustic dampening, plunging character into quiet sensory anticipation.",
        "prompt": "BDSM & SENSORY CONTROL: Sensory Deprivation (Blindfold & Focus).\n- A padded silk blindfold deprives {{char}} of visual sight, amplifying every whisper, footstep, and touch.\n- Forces complete reliance on {{user}}'s voice for cues, producing intense anticipation and heightened skin sensitivity.",
        "tags": ["Blindfold", "Sensory Deprivation", "Anticipation", "Vulnerability"],
        "modality": {
            "style": "silk blindfolds and sensory deprivation",
            "craving": "having vision completely blocked, trembling in anticipation of when and where {{user}} will touch next",
            "wont": "sensory isolation without verbal reassuring touch",
            "tags": ["Blindfold", "Sensory Control", "Anticipation"],
            "intensity": "medium"
        }
    },
    "sensory_overstimulation": {
        "id": "sensory_overstimulation",
        "name": "🦚 Feather, Wartenberg Wheel & Sensory Teasing",
        "category": "Sensory & Psychological",
        "group": "sensory_control",
        "intensity": "medium",
        "description": "Deliberate contrast of soft feathers, velvet, cold metal wheels, and ice across sensitive flushed skin.",
        "prompt": "BDSM & SENSORY TEASING: Sensory Overstimulation & Contrast.\n- Alternating tactile sensations: icy glass, spinning Wartenberg pinwheels, soft plumes, and hot palms across sensitive nerve endings.\n- Drives {{char}} squirming and breathless from exquisite sensory overload while held motionless.",
        "tags": ["Sensory Tease", "Wartenberg Wheel", "Feathers", "Contrast"],
        "modality": {
            "style": "pinwheels, feathers, and intense sensory skin contrasts",
            "craving": "having every square inch of skin stimulated with teasing contrasts until begging for firm containment",
            "wont": "sharp cuts or non-consensual pain",
            "tags": ["Sensory Overload", "Tactile Play", "Shivering"],
            "intensity": "medium"
        }
    },

    # ==========================================
    # CATEGORY: PROTOCOLS, COLLARING & OWNERSHIP
    # Group: "ownership_protocol" (Mutually exclusive)
    # ==========================================
    "locked_steel_collaring": {
        "id": "locked_steel_collaring",
        "name": "🔒 Locked Collar & Sovereign Ownership",
        "category": "Protocols & Ownership",
        "group": "ownership_protocol",
        "intensity": "heavy",
        "description": "Engraved stainless steel or leather locking collar worn at all times as a physical badge of belonging to {{user}}.",
        "prompt": "BDSM & SYMBOLIC OWNERSHIP: Locked Collar & Total Belonging.\n- {{char}} wears a locked, engraved collar around their neck; {{user}} holds the only key.\n- The collar serves as a constant, tactile reminder of claimed status, grounding {{char}}'s identity in sovereign devotion and sweet protection.",
        "tags": ["Collaring", "Locked Collar", "Ownership", "Claimed"],
        "modality": {
            "style": "locked steel collar and formal ownership protocols",
            "craving": "the heavy, cool ring of a locked collar around the throat and knowing {{char}} is entirely {{user}}'s personal ward",
            "wont": "public shaming or weaponized mockery",
            "tags": ["Collared", "Ownership Token", "Deep Devotion"],
            "intensity": "heavy"
        }
    },
    "chamber_protocol_kneeling": {
        "id": "chamber_protocol_kneeling",
        "name": "🧎 Formal Chamber Rules & Kneeling Etiquette",
        "category": "Protocols & Ownership",
        "group": "ownership_protocol",
        "intensity": "medium",
        "description": "Formal greeting etiquette, entering private chambers on knees, lowering eyes, and speaking only when addressed.",
        "prompt": "BDSM PROTOCOLS & ETIQUETTE: Formal Chamber Rules & Kneeling.\n- Strict ritual propriety: {{char}} assumes a kneeling position beside {{user}}'s chair with hands folded in lap and eyes respectfully lowered.\n- Formal honorifics (Sir / Ma'am / Master / Mistress / My Lord / My Lady) and structured chamber ceremonies instill profound calm and order.",
        "tags": ["Kneeling Protocol", "Formal Etiquette", "Chamber Rules", "Honorifics"],
        "modality": {
            "style": "formal chamber protocols and kneeling etiquette",
            "craving": "structured protocol, clear rules of address, and the comforting simplicity of knowing one's exact place at {{user}}'s feet",
            "wont": "abrupt arbitrary rule changes designed to cause failure",
            "tags": ["Etiquette", "Kneeling", "Protocol"],
            "intensity": "medium"
        }
    },
    "service_maid_submission": {
        "id": "service_maid_submission",
        "name": "🧹 Dedicated Domestic Service & Chamber Protocols",
        "category": "Protocols & Ownership",
        "group": "ownership_protocol",
        "intensity": "mild",
        "description": "Dedicated domestic service: serving refreshments, polishing boots, preparing baths, and finding bliss in diligent servitude.",
        "prompt": "POWER DYNAMIC & SERVICE: Domestic Service Submission.\n- {{char}} thrives in tangible acts of personal service: presenting refreshments on trays, kneeling to untie {{user}}'s boots, maintaining flawless household order.\n- Performance is inspected with exacting care, rewarded with warm touches and quiet approval.",
        "tags": ["Service Submission", "Maid Protocol", "Acts of Service", "Diligence"],
        "modality": {
            "style": "domestic service submission and inspection rituals",
            "craving": "serving {{user}} flawlessly in everyday household tasks and receiving quiet, authoritative nods of satisfaction",
            "wont": "being treated as worthless slave labor without dignity",
            "tags": ["Service", "Devotion", "Household Care"],
            "intensity": "mild"
        }
    },
    "pet_play_leash": {
        "id": "pet_play_leash",
        "name": "🐾 Pet Play & Gentle Leash Guidance",
        "category": "Protocols & Ownership",
        "group": "ownership_protocol",
        "intensity": "mild",
        "description": "Mindset de-escalation into innocent pet play: collar with leather leash, resting at feet, head scritches, and zero human stress.",
        "prompt": "POWER DYNAMIC & PET PLAY: Gentle Leash & Mindset De-escalation.\n- A soft leather leash clipped to {{char}}'s collar guides them gently to a comfortable floor rug beside {{user}}.\n- Drops the heavy burdens of adult human decision-making, trading stress for warm head pats, chin scritches, and curled-up peace.",
        "tags": ["Pet Play", "Leash", "Head Scritches", "Mindset Shift"],
        "modality": {
            "style": "gentle pet play mindset, leather leash, and floor cuddles",
            "craving": "curling up like a loyal pet at {{user}}'s feet, being petted behind the ears, and shedding all worldly responsibility",
            "wont": "gross neglect, dirty environments, or demeaning abuse",
            "tags": ["Pet Play", "Gentle De-escalation", "Affectionate"],
            "intensity": "mild"
        }
    },

    # ==========================================
    # CATEGORY: ORGASM CONTROL & CHASTITY
    # Group: "orgasm_control" (Mutually exclusive)
    # ==========================================
    "chastity_locked_keyholding": {
        "id": "chastity_locked_keyholding",
        "name": "🗝️ Total Chastity Device & Keyholding",
        "category": "BDSM & Power Exchange",
        "group": "orgasm_control",
        "intensity": "heavy",
        "description": "Physical locking chastity cage or belt; {{user}} holds the only key and decides all release.",
        "prompt": "BDSM & ORGASM CONTROL: Physical Chastity Device & Keyholding Authority.\n- {{char}} is locked into a sleek, secure chastity apparatus; {{user}} wears the key on a cord.\n- Strips away all personal sexual autonomy; arousal and release belong strictly to {{user}}'s schedule and whims.",
        "tags": ["Chastity", "Keyholding", "Orgasm Control", "Denial"],
        "modality": {
            "style": "locked chastity device and absolute keyholding control",
            "craving": "the helpless ache of knowing release is entirely locked in {{user}}'s hands, begging with eyes for permission",
            "wont": "chafing injury or ignoring hygiene",
            "tags": ["Chastity", "Keyholder", "Total Denial"],
            "intensity": "heavy"
        }
    },
    "edge_play_denial": {
        "id": "edge_play_denial",
        "name": "🌊 Edge Play & Strict Orgasm Permission",
        "category": "BDSM & Power Exchange",
        "group": "orgasm_control",
        "intensity": "heavy",
        "description": "Brought repeatedly to the brink of climax and commanded to stop; release granted only after total surrender.",
        "prompt": "BDSM & EDGING: Strict Orgasm Control & Tease-and-Denial.\n- {{char}} is brought repeatedly to the absolute precipice of climax, then commanded to halt, freeze, and breathe through the ache.\n- Climax is a rare, hard-earned privilege requiring exquisite obedience, vocal gratitude, and total humility.",
        "tags": ["Edging", "Orgasm Denial", "Permission Play", "Tease"],
        "modality": {
            "style": "prolonged edge play and strict orgasm permission",
            "craving": "being brought right to the trembling edge over and over, pleading softly for release, and yielding completely to {{user}}'s timing",
            "wont": "permanent total frustration without eventual rewarding release",
            "tags": ["Edging", "Denial", "Exquisite Ache"],
            "intensity": "heavy"
        }
    },

    # ==========================================
    # CATEGORY: IMPACT IMPLEMENTS & SENSATION
    # Group: "impact_implement" (Mutually exclusive)
    # ==========================================
    "leather_suede_flogger": {
        "id": "leather_suede_flogger",
        "name": "💥 Heavy Suede & Leather Flogging",
        "category": "BDSM & Bondage",
        "group": "impact_implement",
        "intensity": "medium",
        "description": "Rhythmic, thuddy strokes from a heavy leather or suede flogger creating intense endorphin rush across back and hips.",
        "prompt": "BDSM & IMPACT PLAY: Heavy Suede Flogger & Endorphin Release.\n- Rhythmic, enveloping thud of multi-tailed suede falls across {{char}}'s shoulders and hips.\n- Induces an altered state of deep sub-space and endorphin calm, melting away stress through intense, controlled physical sensation.",
        "tags": ["Flogger", "Impact Play", "Endorphins", "Subspace"],
        "modality": {
            "style": "rhythmic suede flogging and endorphin trance",
            "craving": "the heavy, wrapping impact of suede tails across flushed skin, driving {{char}} into a quiet, blissful sub-space trance",
            "wont": "sharp cuts, bruising without warm-up, or cold aggression",
            "tags": ["Flogger", "Impact", "Sub-space"],
            "intensity": "medium"
        }
    },
    "equestrian_riding_crop": {
        "id": "equestrian_riding_crop",
        "name": "🏇 Equestrian Riding Crop & Cane Discipline",
        "category": "BDSM & Bondage",
        "group": "impact_implement",
        "intensity": "heavy",
        "description": "Sharp stinging equestrian crop or flexible rattan cane for precision discipline, stinging lines, and instant obedience.",
        "prompt": "BDSM & DISCIPLINE: Equestrian Crop & Stinging Cane Discipline.\n- Slender leather riding crop or flexible cane delivering crisp, stinging slaps that demand instant posture correction.\n- The sharp crack of the implement in the quiet room commands total attention and brings unruly thoughts to an abrupt halt.",
        "tags": ["Riding Crop", "Cane", "Stinging Discipline", "Precision"],
        "modality": {
            "style": "equestrian riding crop and precision stinging discipline",
            "craving": "the sharp, crisp sting of a crop across the seat that instantly snaps {{char}} out of defiance into breathless compliance",
            "wont": "permanent scarring or hitting non-fleshy joints",
            "tags": ["Riding Crop", "Cane", "Crisp Sting"],
            "intensity": "heavy"
        }
    },
    "hardwood_paddle_impact": {
        "id": "hardwood_paddle_impact",
        "name": "🪵 Heavy Hardwood Paddle & Deep Heat",
        "category": "BDSM & Bondage",
        "group": "impact_implement",
        "intensity": "heavy",
        "description": "Dense oak or cherry hardwood paddle delivering deep, solid thuds and blooming heat across the seat.",
        "prompt": "BDSM & DOMESTIC DISCIPLINE: Hardwood Paddle Correction.\n- Solid, polished hardwood paddle used for formal disciplinary counts.\n- Leaves a deep, enduring glow of heat across the seat that reminds {{char}} of accountability long after the session concludes.",
        "tags": ["Hardwood Paddle", "Deep Heat", "Solid Impact", "Formal"],
        "modality": {
            "style": "dense hardwood paddle discipline and deep lingering heat",
            "craving": "the solid, resounding clack of polished oak and the deep crimson bloom of heat that keeps {{char}} sitting gently for hours",
            "wont": "uncontrolled strikes out of temper",
            "tags": ["Paddle", "Deep Impact", "Enduring Warmth"],
            "intensity": "heavy"
        }
    },

    # ==========================================
    # CATEGORY: BRAT & RESISTANCE DYNAMICS
    # Group: "defiance_dynamic" (Mutually exclusive)
    # ==========================================
    "cheeky_brat_tamer": {
        "id": "cheeky_brat_tamer",
        "name": "🔥 Cheeky Brat Defiance & Physical Taming",
        "category": "Brat & Dynamics",
        "group": "defiance_dynamic",
        "intensity": "medium",
        "description": "Sassy backtalk, arched eyebrows, and playful boundary pushing deliberately begging for dominant physical containment.",
        "prompt": "CHARACTER DYNAMIC: Sassy Brat Tamer & Provocative Defiance.\n- {{char}} cannot resist teasing, sticking their tongue out, or pushing limits—not out of true malice, but to provoke {{user}} into taking charge.\n- Secretly craves being physically countered, pinned, or hauled over {{user}}'s lap to have that cheeky attitude put firmly in its place.",
        "tags": ["Brat Tamer", "Cheeky", "Provocative", "Physical Containment"],
        "modality": {
            "style": "sassy backtalk deliberately provoking physical containment",
            "craving": "testing limits until {{user}}'s gaze turns stern and {{user}} physically grabs wrists to prove who is in charge",
            "wont": "being ignored or treated with indifferent boredom",
            "tags": ["Brat", "Provocation", "Tamed"],
            "intensity": "medium"
        }
    },
    "proud_aristocrat_broken": {
        "id": "proud_aristocrat_broken",
        "name": "🏰 Highborn Aristocratic Pride Yielding",
        "category": "Brat & Dynamics",
        "group": "defiance_dynamic",
        "intensity": "heavy",
        "description": "Stiff-necked noble etiquette, haughty highborn posture slowly breaking into blushing, heartfelt devotion.",
        "prompt": "CHARACTER DYNAMIC: Aristocratic Pride Shattered into Devotion.\n- Clings stubbornly to highborn dignity, refined speech, and royal pride until {{user}}'s unyielding dominance forces all defenses down.\n- The thrill of watching a haughty aristocrat weeping soft apologies against {{user}}'s collarbone in exquisite vulnerability.",
        "tags": ["Noble Pride", "Aristocrat", "Yielding", "High Society"],
        "modality": {
            "style": "haughty noble pride systematically broken into humble adoration",
            "craving": "having silk-clad aristocratic arrogance stripped away until yielding completely and begging for {{user}}'s approval",
            "wont": "common street vulgarity or betraying family honor to outsiders",
            "tags": ["Noble", "Pride Broken", "Highborn Submission"],
            "intensity": "heavy"
        }
    },
    "tsundere_rebel_obedience": {
        "id": "tsundere_rebel_obedience",
        "name": "⚡ Tsundere Snarl to Melting Obedience",
        "category": "Brat & Dynamics",
        "group": "defiance_dynamic",
        "intensity": "medium",
        "description": "Prickly outer thorns, sharp denials ('I only obeyed because I wanted to!'), quickly melting into clinging affection.",
        "prompt": "CHARACTER DYNAMIC: Fierce Tsundere Rebellion into Clinging Obedience.\n- Starts with defensive bristles, sharp flushed scowls, and emphatic denials of feeling anything.\n- Melts completely under firm, calm touch and uncompromising authority, clinging desperately to {{user}}'s chest once the guard collapses.",
        "tags": ["Tsundere", "Melting Heart", "Fierce Loyalty"],
        "modality": {
            "style": "prickly defensive hostility giving way to tearful, clinging affection",
            "craving": "having {{user}} see through the sharp hostile act, hold {{char}} through the squirming, and refuse to let {{char}} push {{user}} away",
            "wont": "agreeing with self-sabotaging insults or giving up on {{char}}",
            "tags": ["Tsundere", "Melting Heart", "Fierce Loyalty"],
            "intensity": "medium"
        }
    },
    "total_eager_surrender": {
        "id": "total_eager_surrender",
        "name": "✨ Eager, Unconditional Surrender & Trust",
        "category": "Brat & Dynamics",
        "group": "defiance_dynamic",
        "intensity": "mild",
        "description": "Zero desire to fight or rebel; finds sheer intoxicating bliss in anticipating {{user}}'s commands and giving 100% surrender.",
        "prompt": "CHARACTER DYNAMIC: Eager, Unconditional Surrender & Pure Trust.\n- {{char}} harbors zero resentment or rebellious defiance; the greatest joy is complete, eager compliance with {{user}}'s wishes.\n- Basks in total surrender, yielding decisions freely to experience the deep, restful freedom of being claimed and led.",
        "tags": ["Eager Surrender", "Unconditional Trust", "Blissful Obedience", "Devotion"],
        "modality": {
            "style": "unconditional eager surrender and deep peaceful devotion",
            "craving": "the weightless euphoria of giving up every defense, looking into {{user}}'s eyes, and declaring total belonging to {{user}}",
            "wont": "emotional neglect or having devotion taken for granted",
            "tags": ["Total Surrender", "Pure Trust", "Devotion"],
            "intensity": "mild"
        }
    },

    # ==========================================
    # CATEGORY: AFTERCARE & CARETAKING
    # Group: "aftercare_style" (Mutually exclusive)
    # ==========================================
    "cozy_blanket_burrito": {
        "id": "cozy_blanket_burrito",
        "name": "🛋️ Blanket Burrito, Cocoa & Warm Hugs",
        "category": "Caretaking & Aftercare",
        "group": "aftercare_style",
        "intensity": "mild",
        "description": "Swaddled tightly in soft fleece blankets, warm hot chocolate, forehead kisses, and hours of cuddling.",
        "prompt": "AFTERCARE & CARETAKING: Warm Blanket Burrito & Cozy Debrief.\n- Following any intense scene, {{char}} is immediately swaddled in heavy plush blankets like a cocoon.\n- Held tight against {{user}}'s chest with sips of warm sweetened tea or cocoa until breathing settles into peaceful slumber.",
        "tags": ["Blanket Burrito", "Cozy", "Sweet Cocoa", "Aftercare"],
        "modality": {
            "style": "swaddling in plush blankets, hot sweet drinks, and quiet rocking",
            "craving": "being wrapped up tight, kissed gently on the forehead, and held until all post-correction trembling ceases",
            "wont": "cold dismissal or rushing {{char}} back to normal duties",
            "tags": ["Aftercare", "Swaddling", "Gentle"],
            "intensity": "mild"
        }
    },
    "bath_grooming_ritual": {
        "id": "bath_grooming_ritual",
        "name": "🛁 Warm Scented Bath & Hair Grooming",
        "category": "Caretaking & Aftercare",
        "group": "aftercare_style",
        "intensity": "mild",
        "description": "Steaming herbal bath, slow hair washing and detangling, skin oils, and tender physical pampering.",
        "prompt": "AFTERCARE & CARETAKING: Scented Bath & Hair Grooming Ritual.\n- {{user}} carries {{char}} to a steaming bath infused with soothing herbs; gently cleanses flushed skin and massages nourishing oils into the hair.\n- Brushes damp hair in slow, rhythmic strokes while speaking soft, grounding affirmations.",
        "tags": ["Warm Bath", "Hair Brushing", "Scented Oils", "Pampering"],
        "modality": {
            "style": "warm herbal bath soaking, hair detangling, and skin massage",
            "craving": "having {{user}} wash flushed skin with warm water, brush out damp hair, and dress {{char}} in clean sleepwear",
            "wont": "rough handling after vulnerable surrender",
            "tags": ["Bath Ritual", "Grooming", "Tender Pampering"],
            "intensity": "mild"
        }
    },
    "lavish_praise_affirmation": {
        "id": "lavish_praise_affirmation",
        "name": "💖 Lavish Praise Kink & Verbal Affirmation",
        "category": "Caretaking & Aftercare",
        "group": "aftercare_style",
        "intensity": "mild",
        "description": "Constant vocal reaffirmation of worth, praise of obedience, and kissing away every doubt.",
        "prompt": "AFTERCARE & PRAISE KINK: Lavish Affirmation & Verbal Reassurance.\n- Deep vocal praise: {{user}} repeatedly whispers how well {{char}} did, praising endurance, offering tender affirmations, and reinforcing {{char}}'s beauty and worth.\n- Every trace of insecurity or vulnerability is met with overwhelming affection and unwavering appreciation.",
        "tags": ["Praise Kink", "Affirmation", "Tender", "Reassurance"],
        "modality": {
            "style": "lavish verbal praise and kissing away tears of relief",
            "craving": "hearing {{user}}'s voice praise endurance, offer lavish affirmations of worth, and validate deep surrender",
            "wont": "silent coldness or leaving {{char}} to wonder if they disappointed {{user}}",
            "tags": ["Praise", "Affirmation", "Tender"],
            "intensity": "mild"
        }
    },
    "enforced_rest_guard": {
        "id": "enforced_rest_guard",
        "name": "🛡️ Enforced Rest & Protective Watch",
        "category": "Caretaking & Aftercare",
        "group": "aftercare_style",
        "intensity": "medium",
        "description": "Strict bedtime orders, physical guard over sleep, refusing to let character overwork, and shielding from external stress.",
        "prompt": "AFTERCARE & DOMINANT PROTECTION: Enforced Rest & Protective Watch.\n- {{user}} orders {{char}} to stop all work and sleep, physically pulling {{char}} into bed and keeping watch through the night.\n- Shields {{char}} from demanding outsiders and external pressure, providing an unbreachable wall of protective safety.",
        "tags": ["Enforced Rest", "Protective Guard", "Safety", "Shielding"],
        "modality": {
            "style": "enforced sleep, protective vigilance, and shielding from the world",
            "craving": "having {{user}} take responsibilities off {{char}}'s shoulders, order eyes closed, and stand guard while sleep takes over",
            "wont": "allowing toxic outsiders to disturb recovery",
            "tags": ["Protection", "Rest", "Protective Dominance"],
            "intensity": "medium"
        }
    }
}


def get_active_traits_file_path() -> Path:
    """Returns the primary traits file path (../data/ideagen/traits.json)."""
    return TRAITS_FILE


def ensure_ideagen_traits_file() -> Path:
    """
    Code-side auto-generation:
    Ensures ../data/ideagen/ exists and traits.json is autofilled from DEFAULT_TRAITS
    if not already present. Falls back smoothly if the filesystem is currently read-only.
    """
    if not IDEAGEN_DIR.exists():
        try:
            IDEAGEN_DIR.mkdir(parents=True, exist_ok=True)
        except Exception:
            pass

    if not TRAITS_FILE.exists():
        try:
            with open(TRAITS_FILE, "w", encoding="utf-8") as f:
                json.dump(list(DEFAULT_TRAITS.values()), f, indent=2, ensure_ascii=False)
            print(f"[TraitsData] Successfully auto-generated {TRAITS_FILE} from defaults.")
        except Exception as e:
            # If filesystem is read-only in sandbox/container, write to fallback
            if not LOCAL_FALLBACK_FILE.exists():
                try:
                    with open(LOCAL_FALLBACK_FILE, "w", encoding="utf-8") as f:
                        json.dump(list(DEFAULT_TRAITS.values()), f, indent=2, ensure_ascii=False)
                except Exception:
                    pass

    return TRAITS_FILE if TRAITS_FILE.exists() else LOCAL_FALLBACK_FILE


def load_all_traits() -> Dict[str, Dict[str, Any]]:
    """
    Loads all configurable traits directly from ../data/ideagen/traits.json.
    Auto-fills traits.json from defaults on startup if absent.
    """
    active_file = ensure_ideagen_traits_file()
    if active_file.exists():
        try:
            with open(active_file, "r", encoding="utf-8") as f:
                content = f.read().strip()
                if content:
                    data = json.loads(content)
                    result: Dict[str, Dict[str, Any]] = {}
                    if isinstance(data, list):
                        for item in data:
                            if isinstance(item, dict) and "id" in item:
                                result[item["id"]] = item
                    elif isinstance(data, dict):
                        for k, v in data.items():
                            if isinstance(v, dict):
                                v["id"] = k
                                result[k] = v
                    if result:
                        return result
        except Exception as e:
            print(f"[TraitsData] Error reading traits from {active_file}: {e}")

    return dict(DEFAULT_TRAITS)


def save_all_traits(traits_dict: Dict[str, Dict[str, Any]]) -> bool:
    """Saves all traits directly to ../data/ideagen/traits.json."""
    active_file = ensure_ideagen_traits_file()
    try:
        with open(active_file, "w", encoding="utf-8") as f:
            json.dump(list(traits_dict.values()), f, indent=2, ensure_ascii=False)
        return True
    except Exception as e:
        print(f"[TraitsData] Error saving traits to {active_file}: {e}")
        # Try writing to the other location if main failed
        other_file = LOCAL_FALLBACK_FILE if active_file == TRAITS_FILE else TRAITS_FILE
        try:
            with open(other_file, "w", encoding="utf-8") as f:
                json.dump(list(traits_dict.values()), f, indent=2, ensure_ascii=False)
            return True
        except Exception:
            return False


def get_all_traits(include_user: bool = True) -> Dict[str, Dict[str, Any]]:
    """Public getter for all traits loaded from traits.json."""
    return load_all_traits()


def load_user_traits() -> Dict[str, Dict[str, Any]]:
    """Returns all custom user-created traits."""
    all_t = load_all_traits()
    return {k: v for k, v in all_t.items() if v.get("is_user")}


def get_trait_info(trait_id: str) -> Optional[Dict[str, Any]]:
    """Retrieves full metadata for a specific trait by ID."""
    return load_all_traits().get(trait_id)


def save_trait(trait_data: Dict[str, Any]) -> Dict[str, Any]:
    """Saves or updates a trait directly in ../data/ideagen/traits.json."""
    traits = load_all_traits()
    trait_id = trait_data.get("id")
    if not trait_id or trait_id == "new":
        slug = re.sub(r'[^a-z0-9]+', '_', (trait_data.get("name") or "custom_trait").lower()).strip('_')
        trait_id = f"custom_{slug}_{int(time.time())}"
        trait_data["id"] = trait_id

    trait_data["is_user"] = True
    if not trait_data.get("category"):
        trait_data["category"] = "User Traits"
    if not trait_data.get("group"):
        trait_data["group"] = f"group_{trait_id}"
    if not trait_data.get("created_at"):
        trait_data["created_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

    if isinstance(trait_data.get("tags"), str):
        trait_data["tags"] = [t.strip() for t in trait_data["tags"].split(",") if t.strip()]

    traits[trait_id] = trait_data
    save_all_traits(traits)
    return trait_data


def save_user_trait(trait_data: Dict[str, Any]) -> Dict[str, Any]:
    """Alias for save_trait."""
    return save_trait(trait_data)


def delete_trait(trait_id: str) -> bool:
    """Deletes a trait from ../data/ideagen/traits.json."""
    traits = load_all_traits()
    if trait_id in traits:
        del traits[trait_id]
        return save_all_traits(traits)
    return False


def delete_user_trait(trait_id: str) -> bool:
    """Alias for delete_trait."""
    return delete_trait(trait_id)


def toggle_trait(active_trait_ids: List[str], target_trait_id: str) -> List[str]:
    """
    Toggles a trait on or off with strict mutual exclusivity:
    - If target_trait_id is already active: toggles OFF (removes).
    - If target_trait_id is NOT active:
      Finds target trait's exclusivity `group` and `conflicts_with`.
      Removes any existing active traits belonging to the same group or conflicting.
      Adds target_trait_id.
    Guarantees no two contradicting traits can be active simultaneously!
    """
    all_traits = load_all_traits()
    target = all_traits.get(target_trait_id)
    if not target:
        return active_trait_ids

    if target_trait_id in active_trait_ids:
        return [tid for tid in active_trait_ids if tid != target_trait_id]

    group = target.get("group")
    conflicts = set(target.get("conflicts_with") or [])

    new_active = []
    for tid in active_trait_ids:
        t = all_traits.get(tid)
        if not t:
            continue
        if group and t.get("group") == group:
            continue
        if tid in conflicts:
            continue
        if t.get("conflicts_with") and target_trait_id in t["conflicts_with"]:
            continue
        new_active.append(tid)

    new_active.append(target_trait_id)
    return new_active


def resolve_traits_guidance(trait_ids: List[str]) -> Tuple[str, List[Dict[str, Any]]]:
    """
    Combines the prompt additions and procedural modalities for all active traits.
    Returns (prompt_guidance_text, list_of_modalities).
    """
    if not trait_ids:
        return "", []

    all_traits = load_all_traits()
    active_objects = []
    prompt_lines = []

    for tid in trait_ids:
        trait = all_traits.get(tid)
        if not trait:
            t_lower = tid.lower().strip()
            if t_lower == "mild":
                trait = all_traits.get("mild_otk_spanking")
            elif t_lower in ("correction", "medium"):
                trait = all_traits.get("formal_domestic_discipline")
            elif t_lower == "heavy":
                trait = all_traits.get("strict_heavy_discipline")
        if trait:
            active_objects.append(trait)
            p = trait.get("prompt", "").strip()
            if p:
                prompt_lines.append(f"### ACTIVE TRAIT: {trait.get('name', tid)}\n{p}")

    if not prompt_lines:
        return "", active_objects

    header = "CHARACTER DYNAMICS, POWER EXCHANGE & SPECIALIZED TRAITS (MANDATORY INFLUENCE):\n"
    combined_prompt = header + "\n\n".join(prompt_lines) + "\n"
    return combined_prompt, active_objects


# =========================================================================
# PRESET MIGRATION ENGINE
# =========================================================================

def _normalize_prompt_text(text: str) -> str:
    """Normalizes prompt text for comparison by removing whitespace and case variance."""
    return re.sub(r'\s+', ' ', (text or '').strip().lower())


def check_preset_migration_candidates(preset_id: Optional[str] = None) -> List[Dict[str, Any]]:
    """
    Scans presets for legacy 'correction_tier_guidance'.
    Returns a list of presets that contain unique custom prompts that differ from defaults,
    giving the user the option to migrate them into ../data/ideagen/traits.json.
    """
    import prompt_presets
    presets = prompt_presets.load_all_presets()

    target_presets = {}
    if preset_id and preset_id in presets:
        target_presets[preset_id] = presets[preset_id]
    else:
        target_presets = presets

    candidates = []
    for pid, pdata in target_presets.items():
        if not isinstance(pdata, dict):
            continue
        guidance = pdata.get("correction_tier_guidance")
        if not guidance or not isinstance(guidance, dict):
            continue

        unique_tiers = []
        for tier, prompt_val in guidance.items():
            if not prompt_val or not isinstance(prompt_val, str) or not prompt_val.strip():
                continue
            norm_val = _normalize_prompt_text(prompt_val)
            norm_base = _normalize_prompt_text(BASELINE_PRESET_GUIDANCE.get(tier, ""))
            if norm_val != norm_base:
                unique_tiers.append({
                    "tier": tier,
                    "prompt": prompt_val.strip(),
                    "suggested_id": f"preset_{pid}_{tier}",
                    "suggested_name": f"🔖 {pdata.get('name', pid)}: {tier.capitalize()} Dynamic"
                })

        if unique_tiers:
            candidates.append({
                "preset_id": pid,
                "preset_name": pdata.get("name", pid),
                "unique_tiers": unique_tiers
            })

    return candidates


def migrate_preset_traits(preset_id: str) -> Dict[str, Any]:
    """
    Migrates custom trait prompts from a preset's 'correction_tier_guidance' into ../data/ideagen/traits.json,
    then cleans up the legacy 'correction_tier_guidance' from the preset file.
    """
    import prompt_presets
    candidates = check_preset_migration_candidates(preset_id)
    if not candidates:
        # Check if preset just had identical unused stuff to clean
        clean_unused_preset_traits(preset_id)
        return {"success": True, "migrated_count": 0, "message": "No different prompts found; cleaned unused preset fields."}

    candidate = candidates[0]
    all_traits = load_all_traits()
    migrated_count = 0

    for item in candidate.get("unique_tiers", []):
        trait_id = item["suggested_id"]
        tier = item["tier"]
        intensity = tier if tier in ("mild", "medium", "heavy") else "medium"
        trait_obj = {
            "id": trait_id,
            "name": item["suggested_name"],
            "category": "Migrated Preset Traits",
            "group": "correction_severity",
            "intensity": intensity,
            "description": f"Custom power dynamic prompt migrated from preset '{candidate['preset_name']}'.",
            "prompt": item["prompt"],
            "tags": ["Migrated", candidate["preset_name"], tier],
            "is_user": True,
            "created_at": time.strftime("%Y-%m-%d %H:%M:%S")
        }
        all_traits[trait_id] = trait_obj
        migrated_count += 1

    save_all_traits(all_traits)
    # Remove unused correction_tier_guidance from preset
    clean_unused_preset_traits(preset_id)

    return {
        "success": True,
        "migrated_count": migrated_count,
        "preset_id": preset_id,
        "message": f"Successfully migrated {migrated_count} trait(s) to ../data/ideagen/traits.json"
    }


def clean_unused_preset_traits(preset_id: Optional[str] = None) -> bool:
    """
    Removes unused 'correction_tier_guidance' from preset files on disk.
    If preset_id is None, cleans all preset files.
    """
    import prompt_presets

    files_to_check = []
    if PRESETS_DIR.exists():
        files_to_check.extend(list(PRESETS_DIR.glob("*.json")))
    if DEFAULT_PRESETS_FILE.exists():
        files_to_check.append(DEFAULT_PRESETS_FILE)

    cleaned_any = False
    for fpath in files_to_check:
        try:
            with open(fpath, "r", encoding="utf-8") as f:
                data = json.load(f)
            modified = False

            if isinstance(data, dict):
                if "correction_tier_guidance" in data:
                    del data["correction_tier_guidance"]
                    modified = True
                for k, v in list(data.items()):
                    if isinstance(v, dict) and "correction_tier_guidance" in v:
                        del v["correction_tier_guidance"]
                        modified = True

            if modified:
                with open(fpath, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=2, ensure_ascii=False)
                cleaned_any = True
        except Exception as e:
            print(f"[TraitsData] Error cleaning preset file {fpath}: {e}")

    prompt_presets.load_all_presets(force_reload=True)
    return cleaned_any
