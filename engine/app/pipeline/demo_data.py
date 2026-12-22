"""Curated offline dialogue & multi-language localization table for bundled CC0 demo pages.

Used when running in `demo-cache` mode or as a graceful zero-Wi-Fi fallback
when Ollama / NLLB weights are not yet downloaded on the presenter's laptop.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.schemas import TargetLanguage


@dataclass(frozen=True)
class CuratedEntry:
    """Authentic manga dialogue translation with literal nuance note."""

    ja: str
    translations: dict[TargetLanguage, str]
    literal_notes: dict[TargetLanguage, str]


CURATED_DIALOGUES: list[CuratedEntry] = [
    # Page 1: Midnight Station (深夜のホーム)
    CuratedEntry(
        ja="終電、もう行っちゃったよ…",
        translations={
            "en": "The last train... already left.",
            "ar": "القطار الأخير... قد غادر بالفعل.",
            "fr": "Le dernier train... est déjà parti.",
            "es": "El último tren... ya se fue.",
        },
        literal_notes={
            "en": "Literal: 'Last train, already ended up going.' (~chau adds regret)",
            "ar": "حرفياً: القطار الأخير ذهب بالفعل (صيغة الندم ~ちゃった)",
            "fr": "Littéral : « Le dernier train est déjà parti (regret). »",
            "es": "Literal: 'El último tren ya terminó yéndose' (matiz de lamento)",
        },
    ),
    CuratedEntry(
        ja="大丈夫。朝まで歩こう。",
        translations={
            "en": "It's fine. Let's walk till dawn.",
            "ar": "لا بأس. لنمشِ حتى الفجر.",
            "fr": "C'est rien. Marchons jusqu'à l'aube.",
            "es": "No pasa nada. Caminemos hasta el alba.",
        },
        literal_notes={
            "en": "Literal: 'All right. Until morning, let's walk.'",
            "ar": "حرفياً: لا بأس، لنمشِ حتى الصباح.",
            "fr": "Littéral : « Tout va bien. Marchons jusqu'au matin. »",
            "es": "Literal: 'Está bien. Caminemos hasta la mañana.'",
        },
    ),
    CuratedEntry(
        ja="ほら、雨が上がってきた！",
        translations={
            "en": "Look! The rain is clearing up!",
            "ar": "انظر! المطر بدأ ينقشع!",
            "fr": "Regarde ! La pluie s'arrête !",
            "es": "¡Mira! ¡La lluvia está parando!",
        },
        literal_notes={
            "en": "Literal: 'Hey/Look, the rain has risen/lifted!' (ame ga agaru = rain stops)",
            "ar": "حرفياً: انظر، المطر ارتفع (تعبير ياباني يعني توقف المطر)",
            "fr": "Littéral : « Tiens, la pluie s'est levée ! » (idiome : la pluie cesse)",
            "es": "Literal: '¡Oye, la lluvia se levantó!' (modismo: dejó de llover)",
        },
    ),
    CuratedEntry(
        ja="この街、まだ眠らないな。",
        translations={
            "en": "This city never really sleeps, huh.",
            "ar": "هذه المدينة لا تنام حقاً.",
            "fr": "Cette ville ne dort jamais vraiment.",
            "es": "Esta ciudad nunca duerme de verdad.",
        },
        literal_notes={
            "en": "Literal: 'This town still doesn't sleep, right.' (masculine reflective 'na')",
            "ar": "حرفياً: هذه المدينة لا تزال لا تنام (نبرة تأملية هادئة)",
            "fr": "Littéral : « Cette ville ne dort toujours pas, hein. »",
            "es": "Literal: 'Esta ciudad aún no duerme, ¿eh?'",
        },
    ),
    # Page 2: Dojo Duel (道場の決闘)
    CuratedEntry(
        ja="その構え…本気か！？",
        translations={
            "en": "That stance... are you serious?!",
            "ar": "تلك الوقفة... هل أنت جاد؟!",
            "fr": "Cette garde... tu es sérieux ?!",
            "es": "Esa postura... ¿vas en serio?!",
        },
        literal_notes={
            "en": "Literal: 'That kamae (martial stance)... real intent?'",
            "ar": "حرفياً: تلك الوضعية القتالية (كامايه)... هل تقصدها حقاً؟",
            "fr": "Littéral : « Cette posture (kamae)... tu es sérieux ? »",
            "es": "Literal: 'Esa guardia (kamae)... ¿es de verdad?'",
        },
    ),
    CuratedEntry(
        ja="迷いを捨てろ！刃を見ろ！",
        translations={
            "en": "Drop your hesitation! Watch the blade!",
            "ar": "اطرح ترددك جانباً! راقب النصل!",
            "fr": "Chasse ton hésitation ! Regarde la lame !",
            "es": "¡Deja la duda! ¡Mira la hoja!",
        },
        literal_notes={
            "en": "Literal: 'Throw away hesitation! Look at the blade!' (imperative -ro)",
            "ar": "حرفياً: ارمِ التردد! انظر إلى النصل! (صيغة أمر حازمة)",
            "fr": "Littéral : « Jette ton hésitation ! Regarde la lame ! »",
            "es": "Literal: '¡Desecha la duda! ¡Observa el filo!'",
        },
    ),
    CuratedEntry(
        ja="見えた…一瞬の隙！",
        translations={
            "en": "I see it... a split-second opening!",
            "ar": "رأيتها... ثغرة لجزء من الثانية!",
            "fr": "Je la vois... une faille d'un instant !",
            "es": "¡La veo... una brecha de un instante!",
        },
        literal_notes={
            "en": "Literal: 'Became visible... a single instant's gap (suki)!'",
            "ar": "حرفياً: ظهرت... فجوة لحظية واحدة (سوكي)!",
            "fr": "Littéral : « C'est apparu... l'ouverture d'un instant ! »",
            "es": "Literal: 'Se vio... ¡un hueco de un solo instante!'",
        },
    ),
    CuratedEntry(
        ja="勝負あり！！",
        translations={
            "en": "Match decided!!",
            "ar": "حُسمت المبارزة!!",
            "fr": "Le duel est décidé !!",
            "es": "¡¡Duelo decidido!!",
        },
        literal_notes={
            "en": "Literal: 'Victory/defeat exists' (traditional kendo/dojo call)",
            "ar": "حرفياً: وُجد الحسم (نداء تقليدي في مبارزات الكيندو)",
            "fr": "Littéral : « Il y a victoire et défaite » (annonce de dojo)",
            "es": "Literal: 'Hay victoria/derrota' (fallo tradicional de dojo)",
        },
    ),
    # Page 3: Rooftop Signal (屋上の電波)
    CuratedEntry(
        ja="応答せよ、こちら屋上班！",
        translations={
            "en": "Come in! This is Rooftop Squad!",
            "ar": "أجيبوا! هنا فرقة السطح!",
            "fr": "Répondez ! Ici l'équipe du toit !",
            "es": "¡Respondan! ¡Aquí el escuadrón de la azotea!",
        },
        literal_notes={
            "en": "Literal: 'Respond, this side is rooftop unit!' (radio protocol)",
            "ar": "حرفياً: استجيبوا، هنا وحدة السطح (بروتوكول لاسلكي)",
            "fr": "Littéral : « Répondez, ici l'unité du toit ! »",
            "es": "Literal: '¡Responde, aquí la unidad de la azotea!'",
        },
    ),
    CuratedEntry(
        ja="ノイズが強すぎる…聞こえない！",
        translations={
            "en": "Too much static... I can't hear you!",
            "ar": "التشويش قوي جداً... لا أسمعك!",
            "fr": "Trop de parasites... je n'entends rien !",
            "es": "Demasiada estática... ¡no te oigo!",
        },
        literal_notes={
            "en": "Literal: 'Noise is too strong... cannot be heard!'",
            "ar": "حرفياً: الضوضاء قوية أكثر من اللازم... لا يُسمع!",
            "fr": "Littéral : « Le bruit est trop fort... inaudible ! »",
            "es": "Literal: 'El ruido es demasiado fuerte... ¡no se oye!'",
        },
    ),
    CuratedEntry(
        ja="周波数を七四・二に合わせろ！",
        translations={
            "en": "Tune frequency to 74.2 now!",
            "ar": "اضبط التردد على ٧٤٫٢ حالاً!",
            "fr": "Règle la fréquence sur 74,2 !",
            "es": "¡Sintoniza la frecuencia 74.2!",
        },
        literal_notes={
            "en": "Literal: 'Match the frequency to 74.2!'",
            "ar": "حرفياً: طابق التردد على 74.2!",
            "fr": "Littéral : « Aligne la fréquence sur 74,2 ! »",
            "es": "Literal: '¡Ajusta la frecuencia a 74.2!'",
        },
    ),
    CuratedEntry(
        ja="繋がった！データ送信開始！",
        translations={
            "en": "We're linked! Starting data upload!",
            "ar": "تم الاتصال! بدء إرسال البيانات!",
            "fr": "Connexion établie ! Envoi des données !",
            "es": "¡Conectados! ¡Iniciando envío de datos!",
        },
        literal_notes={
            "en": "Literal: 'Connected! Data transmission start!'",
            "ar": "حرفياً: اتصلنا! بدء إرسال البيانات!",
            "fr": "Littéral : « Connecté ! Début de transmission ! »",
            "es": "Literal: '¡Conectado! ¡Inicio de transmisión de datos!'",
        },
    ),
]

CURATED_BY_JA: dict[str, CuratedEntry] = {entry.ja: entry for entry in CURATED_DIALOGUES}

# Sample page scripts indexed by deterministic page signature (or bubble index fallback)
SAMPLE_SCRIPTS: dict[str, list[str]] = {
    "station": [
        "終電、もう行っちゃったよ…",
        "大丈夫。朝まで歩こう。",
        "ほら、雨が上がってきた！",
        "この街、まだ眠らないな。",
    ],
    "dojo": [
        "その構え…本気か！？",
        "迷いを捨てろ！刃を見ろ！",
        "見えた…一瞬の隙！",
        "勝負あり！！",
    ],
    "rooftop": [
        "応答せよ、こちら屋上班！",
        "ノイズが強すぎる…聞こえない！",
        "周波数を七四・二に合わせろ！",
        "繋がった！データ送信開始！",
    ],
}
