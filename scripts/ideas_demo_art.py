"""
데모 가게 카드 그림(가상 프로젝트용, 직접 그린 SVG) → 정사각형 PNG data URL.
scripts/ideas-demo-seed.py가 카드 모양(card.look)에 넣는다. 그림을 PNG로 바꿀 때 Playwright(Chrome)를 쓴다(장면 스크립트와 같음).
"""
import base64
import os
MARK = '<g transform="translate(14 12) scale(0.6)"><path d="M34 60 Q60 22 86 60 Z" fill="#F2B544"></path><path d="M60 93 V62" stroke="#F2B544" stroke-width="8" stroke-linecap="round"></path><path d="M22 86 Q60 116 98 86" fill="none" stroke="#F2B544" stroke-width="8" stroke-linecap="round"></path><circle cx="22" cy="86" r="11" fill="#F5EFE7"></circle><circle cx="60" cy="101" r="11" fill="#F5EFE7"></circle><circle cx="98" cy="86" r="11" fill="#F5EFE7"></circle></g>'
ICONS = {
 "school": '<rect width="100" height="100" rx="22" fill="#2F4F78"></rect><rect x="24" y="26" width="52" height="40" rx="8" fill="#F5EFE7"></rect><path d="M36 64 L32 78 L48 64 Z" fill="#F5EFE7"></path><path d="M33 39 H67 M33 47 H67 M33 55 H55" stroke="#2F4F78" stroke-width="4" stroke-linecap="round"></path>',
 "book": '<rect width="100" height="100" rx="22" fill="#2F5D45"></rect><rect x="22" y="60" width="56" height="13" rx="3" fill="#F5EFE7"></rect><rect x="27" y="45" width="48" height="13" rx="3" fill="#C9E4C5"></rect><rect x="22" y="30" width="52" height="13" rx="3" fill="#F2B544"></rect>',
 "mole": '<rect x="1" y="1" width="98" height="98" rx="22" fill="#221B16" stroke="#4A3E34" stroke-width="2"></rect>' + MARK,
 "schedule": '<rect width="100" height="100" rx="22" fill="#5B3A6E"></rect><rect x="24" y="27" width="52" height="48" rx="8" fill="#F5EFE7"></rect><rect x="24" y="27" width="52" height="13" rx="6" fill="#E3C8F0"></rect><path d="M38 59 l7 7 l14 -14" stroke="#5B3A6E" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"></path>',
 "meal": '<rect width="100" height="100" rx="22" fill="#7A4A2A"></rect><path d="M22 52 H78 A28 28 0 0 1 22 52 Z" fill="#F5EFE7"></path><path d="M40 28 q4 6 0 12 M50 24 q4 6 0 12 M60 28 q4 6 0 12" stroke="#F2B544" stroke-width="4" fill="none" stroke-linecap="round"></path>',
}
IMAGES = {
 "pitch": '<rect width="100" height="100" fill="#23402F"></rect><rect y="74" width="100" height="26" fill="#2E5A3D"></rect><rect x="16" y="52" width="38" height="22" rx="4" fill="#8A8F96"></rect><circle cx="27" cy="46" r="11" fill="#3A3F46" stroke="#C7CCD2" stroke-width="3"></circle><circle cx="44" cy="46" r="11" fill="#3A3F46" stroke="#C7CCD2" stroke-width="3"></circle><rect x="22" y="74" width="4" height="10" fill="#8A8F96"></rect><rect x="44" y="74" width="4" height="10" fill="#8A8F96"></rect><path d="M58 44 H70" stroke="#F5EFE7" stroke-width="2" stroke-dasharray="3 3"></path><circle cx="78" cy="42" r="6" fill="#F5EFE7"></circle>',
 "cafe": '<rect width="100" height="100" fill="#1D2740"></rect><rect x="58" y="14" width="30" height="34" rx="2" fill="#2A3A5E"></rect><path d="M73 14 V48 M58 31 H88" stroke="#1D2740" stroke-width="2"></path><circle cx="81" cy="22" r="3" fill="#F5EFE7"></circle><path d="M44 40 L74 72 L14 72 Z" fill="#F2B544" opacity="0.16"></path><rect x="8" y="72" width="84" height="6" rx="2" fill="#6B4A2E"></rect><path d="M28 72 V44 L42 34" stroke="#C7CCD2" stroke-width="3" fill="none" stroke-linecap="round"></path><path d="M36 30 L54 38 L45 46 Z" fill="#F2B544"></path><rect x="58" y="64" width="22" height="8" rx="1" fill="#F5EFE7"></rect>',
 "flea": '<rect width="100" height="100" fill="#E8684A"></rect><circle cx="82" cy="18" r="9" fill="#FFF4E6"></circle><text x="10" y="44" font-family="Noto Sans KR, sans-serif" font-weight="700" font-size="17" fill="#FFF4E6">캠퍼스</text><text x="10" y="64" font-family="Noto Sans KR, sans-serif" font-weight="700" font-size="17" fill="#FFF4E6">플리마켓</text><text x="10" y="86" font-family="Noto Sans KR, sans-serif" font-size="7" fill="#FFF4E6">토요일 · 학생회관 앞</text>',
}
def icon(key, size):
    return f'<svg viewBox="0 0 100 100" width="{size}" height="{size}" aria-hidden="true">{ICONS[key]}</svg>'
def image(key):
    return f'<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" style="width: 100%; height: 100%; display: block" aria-hidden="true">{IMAGES[key]}</svg>'

def _svg(key):
    if key in ICONS:
        return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512">{ICONS[key]}</svg>', 512
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="800" height="800" preserveAspectRatio="xMidYMid slice">{IMAGES[key]}</svg>', 800


def png_data_urls(keys):
    """{키: data URL}. 아이콘은 512px(투명 모서리), 이미지·통째 카드는 800px."""
    from playwright.sync_api import sync_playwright

    out = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
        page = browser.new_page()
        for key in keys:
            svg, size = _svg(key)
            page.set_viewport_size({"width": size, "height": size})
            page.set_content(f'<html><body style="margin:0;background:transparent">{svg}</body></html>')
            png = page.locator("svg").screenshot(omit_background=True, type="png")
            out[key] = "data:image/png;base64," + base64.b64encode(png).decode()
        browser.close()
    return out
