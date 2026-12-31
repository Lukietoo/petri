"""Run against the production preview with Playwright and Chromium."""
import os
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright


def expect_seed(page, seed, in_map):
    def matches(url):
        params = parse_qs(urlsplit(url).fragment)
        return params.get("s") == [seed] and ("m" in params) == in_map

    page.wait_for_url(matches)
    assert page.locator("body.map-mode").count() == int(in_map)


def main():
    url = os.environ.get("PETRI_TEST_URL", "http://127.0.0.1:4173/")
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_EXECUTABLE"),
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        try:
            for width, height, seed in [(900, 650, "ring.42"), (390, 844, "noise.77")]:
                page = browser.new_page(viewport={"width": width, "height": height})
                page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
                page.goto(url + "#s=" + seed + "&r=0.25&v=1")
                page.wait_for_selector("body.ready")
                original = page.url
                page.keyboard.press("m")
                expect_seed(page, seed, True)
                page.reload()
                page.wait_for_selector("body.ready")
                page.keyboard.press("m")
                expect_seed(page, seed, False)
                assert page.url == original
                page.keyboard.press("m")
                expect_seed(page, seed, True)
                page.keyboard.press("1")
                expect_seed(page, seed, False)
                page.keyboard.press("m")
                expect_seed(page, seed, True)
                page.keyboard.press("h")
                page.mouse.click(width // 2, height // 2)
                expect_seed(page, seed, False)
                assert "f=0.05&k=0.0575" in page.url
                print(f"{width}px passed toggle, reload, preset and map pick with {seed}")
                page.close()
        finally:
            browser.close()


if __name__ == "__main__":
    main()
