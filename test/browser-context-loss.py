"""Optional Chromium smoke; start the production preview server first."""
import os
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright


def main():
    url = os.environ.get("PETRI_TEST_URL", "http://127.0.0.1:4173/")
    executable = os.environ.get("CHROMIUM_EXECUTABLE")
    with sync_playwright() as p:
        browser = p.chromium.launch(
            **({"executable_path": executable} if executable else {}),
            args=["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        try:
            for width, height in [(750, 600), (390, 844)]:
                page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
                page.goto(url + "#f=0.0545&k=0.062&c=abyss&s=spots.12&r=0.25&v=1")
                page.wait_for_selector("body.ready", timeout=45000)
                page.locator("#presets button").last.click()
                page.locator("#palettes button").last.click()
                stain = page.locator("#palettes .active").get_attribute("data-id")
                # Lose the actual graphics context, not a mocked DOM event.
                page.evaluate("document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
                page.get_by_role("alert").wait_for(timeout=45000)
                button = page.get_by_role("button", name="Restart dish")
                assert button.is_visible()
                assert not page.locator("#panel").is_visible()
                assert page.evaluate("document.activeElement.textContent") == "Restart dish"
                assert "live pattern is not saved" in page.get_by_role("alert").inner_text()
                state = parse_qs(urlsplit(page.url).fragment)
                assert state["c"] == [stain]
                assert state["s"] == ["spots.12"]
                page.set_viewport_size({"width": width - 8, "height": height - 8})
                page.keyboard.press("r")
                assert parse_qs(urlsplit(page.url).fragment) == state
                button.click()
                page.wait_for_selector("body.ready", timeout=45000)
                assert page.locator("#panel").is_visible()
                assert not page.locator("#error").is_visible()
                assert page.locator("#palettes .active").get_attribute("data-id") == stain
                assert page.locator("#seed-label").inner_text() == "spots · 12"
                assert parse_qs(urlsplit(page.url).fragment) == state
                assert page.evaluate("!document.querySelector('canvas').getContext('webgl2').isContextLost()")
                page.wait_for_function("Number(document.querySelector('#fps').textContent)>0", timeout=45000)
                assert not errors, errors
                print(f"{width}px: real context loss, current settings saved, restart restores live WebGL2 and controls")
                page.close()
        finally:
            browser.close()


if __name__ == "__main__":
    main()
