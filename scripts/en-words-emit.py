"""
영어 단어 데이터(학습 모듈 '📗 단어'가 쓰는 뜻·예문·불규칙 형태)를 영어앱(Languagebank) 저장소에서 만든다.

  python scripts/en-words-emit.py <english-chat-mvp-android 폴더>

읽는 것(영어앱 src/lib/curriculum/):
  vocab/en.ts                 빈도 순 단어·품사 — FrequencyWords(Hermit Dave, OpenSubtitles 2018 en_50k) CC BY-SA 4.0,
                              3,001위부터는 같은 출처 다음 순위에서 고름(원어민 확인 전)
  dictionary/en-gloss.json    짧은 한국어 뜻(languagebank, 약 2,400개)
  word-sentences/en.json      단어마다 예문(languagebank가 쓴 문장 + 한국어 뜻, 빈칸 조각)
  word-traits/en.json         불규칙 형태(과거·과거분사·복수)

쓰는 것: src/lib/learn/data/enWords.ts — 손으로 고치지 않는다.
  EN_WORDS  줄마다 "단어\t품사\t뜻\t예문\t예문 뜻\t빈칸" (빈도 순, 없는 칸은 빈칸)
  EN_FORMS  줄마다 "형태\t기본형"
출처 표시: public/credits/en-words.txt (이 스크립트가 같이 씀).
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src/lib/learn/data/enWords.ts"
CREDITS = ROOT / "public/credits/en-words.txt"


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "")).replace("\t", " ").strip()


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit("영어앱 저장소 폴더를 주세요: python scripts/en-words-emit.py <english-chat-mvp-android>")
    cur = Path(sys.argv[1]) / "src/lib/curriculum"
    vocab = (cur / "vocab/en.ts").read_text(encoding="utf-8")
    words = re.findall(r'\[\s*"([^"]+)",\s*"([^"]*)"', vocab)
    gloss = json.loads((cur / "dictionary/en-gloss.json").read_text(encoding="utf-8"))
    sentences = json.loads((cur / "word-sentences/en.json").read_text(encoding="utf-8"))
    traits = json.loads((cur / "word-traits/en.json").read_text(encoding="utf-8"))

    rows, seen = [], set()
    for word, pos in words:
        key = word.lower()
        if key in seen:
            continue
        seen.add(key)
        ex = next(
            (s for s in sentences.get(f"w|{word}", []) if s.get("blank") and re.search(rf"\b{re.escape(s['blank'])}\b", s.get("text", ""))),
            None,
        )
        rows.append("\t".join([clean(word), clean(pos), clean(gloss.get(word, "")), clean(ex["text"]) if ex else "", clean(ex.get("ko", "")) if ex else "", clean(ex["blank"]) if ex else ""]))

    forms = []
    for base, info in traits.items():
        for form in (info.get("f") or {}).values():
            for one in str(form).split("/"):
                one = clean(one).lower()
                if one and one != base.lower():
                    forms.append(f"{one}\t{base.lower()}")
    forms = sorted(set(forms))

    head = [
        "// 영어 단어 데이터 — 자동 생성(scripts/en-words-emit.py), 손으로 고치지 않는다.",
        "// 단어 목록: FrequencyWords (Hermit Dave, OpenSubtitles 2018 en_50k), CC BY-SA 4.0 — 이 목록을 고친 것도 같은 라이선스(독점 자산으로 팔지 않음).",
        "// 뜻·예문·예문 뜻: languagebank. 3,001위 이후 단어와 한국어 뜻은 원어민 확인 전. 출처 표시: public/credits/en-words.txt",
        "",
        "/** 줄마다 \"단어\\t품사\\t뜻\\t예문\\t예문 뜻\\t빈칸\"(빈도 순). */",
        f"export const EN_WORDS = {json.dumps(chr(10).join(rows), ensure_ascii=False)};",
        "",
        "/** 줄마다 \"형태\\t기본형\"(불규칙 과거·과거분사·복수). */",
        f"export const EN_FORMS = {json.dumps(chr(10).join(forms), ensure_ascii=False)};",
        "",
    ]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(head), encoding="utf-8")

    CREDITS.parent.mkdir(parents=True, exist_ok=True)
    CREDITS.write_text(
        "\n".join(
            [
                "English word list used by the learning module (📗 단어)",
                "",
                "Word list and frequency order: FrequencyWords by Hermit Dave (https://github.com/hermitdave/FrequencyWords),",
                "OpenSubtitles 2018 en_50k, licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).",
                "Changes: grouped into dictionary forms, names and noise removed; ranks after 3,000 picked from the same source (not yet reviewed by native speakers).",
                "The adapted list is shared under the same license.",
                "",
                "Korean meanings, example sentences and their Korean translations: languagebank.",
                f"Words: {len(rows)} · irregular forms: {len(forms)}",
                "",
            ]
        ),
        encoding="utf-8",
    )
    with_gloss = sum(1 for r in rows if r.split("\t")[2])
    with_ex = sum(1 for r in rows if r.split("\t")[3])
    print(f"{OUT.relative_to(ROOT)}: 단어 {len(rows)} (뜻 {with_gloss}, 예문 {with_ex}), 불규칙 형태 {len(forms)}, {OUT.stat().st_size // 1024}KB")


if __name__ == "__main__":
    main()
