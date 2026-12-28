#!/usr/bin/env python3
"""Local-only appearance regression for TimeTrack V8.

Uses a fresh Chromium context, synthetic data, and disconnected account responses.
The optional assets directory supplies real cached Chart.js, Font Awesome, and
compiled Tailwind when public CDNs are unavailable. No production account, Drive
data, or browser session is used.

  python3 tests/appearance-browser.py --launch-config /path/browser.json \
      --assets /path/cached-assets --output /path/appearance-artifacts
"""
import argparse
import functools
import http.server
import json
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fixture():
    tasks = []
    for index, (title, priority, status, estimate, subcategory) in enumerate([
        ("Hoàn thiện hồ sơ thầu", "high", "doing", 120, "Làm hồ sơ thầu"),
        ("Kiểm tra chất lượng khu A", "normal", "todo", 45, "Kiểm tra hiện trường"),
        ("Đọc tài liệu và ghi chú", "low", "todo", 30, "Đọc sách"),
        ("Tổng hợp công việc cuối ngày", "normal", "todo", 20, "Làm hồ sơ thầu"),
        ("Xem tin nhắn nhóm", "normal", "done", 15, "Xem tin nhắn nhóm"),
    ]):
        tasks.append({
            "id": f"appearance-plan-{index + 1}", "title": title,
            "notes": "Dữ liệu kiểm tra cục bộ. Không liên quan tài khoản thực.",
            "category": "Cá nhân" if subcategory == "Đọc sách" else "Làm việc",
            "subCategory": subcategory, "plannedDate": "2026-12-23",
            "plannedTime": "09:00" if index == 0 else "", "dueDate": "",
            "priority": priority, "status": status, "estimateMinutes": estimate,
            "steps": [{"id": f"appearance-step-{index}", "text": "Kiểm tra tài liệu", "done": False}] if index == 0 else [],
            "repeat": "none", "repeatAnchorDate": "", "seriesId": "",
            "generatedFrom": "", "recurrenceIndex": 0,
            "createdAt": "2026-12-22T03:00:00.000Z", "updatedAt": "2026-12-22T03:00:00.000Z",
            "completedAt": "2026-12-23T01:00:00.000Z" if status == "done" else None,
            "deletedAt": None,
        })
    return {
        "plannerVersion": 1,
        "categories": {"Làm việc": ["Kiểm tra hiện trường", "Làm hồ sơ thầu", "Xem tin nhắn nhóm"],
                       "Cá nhân": ["Đọc sách", "Tập thể dục"]},
        "plans": tasks,
        "logs": [{"id": 1797991200000, "category": "Làm việc", "subCategory": "Làm hồ sơ thầu",
                  "startTime": "2026-12-23T08:00", "endTime": "2026-12-23T08:45",
                  "note": "Rà soát hồ sơ", "autoEnd": False, "planId": "appearance-plan-1"}],
    }


CONTRAST_SCRIPT = r"""(element, pseudo) => {
  const parse = value => {
    const parts = value.match(/[\d.]+/g);
    if (!parts || parts.length < 3) throw Error('Unsupported computed color: ' + value);
    return [Number(parts[0]),Number(parts[1]),Number(parts[2]),parts.length > 3 ? Number(parts[3]) : 1];
  };
  const over = (front, back) => front.slice(0,3).map((n,i) => n*front[3]+back[i]*(1-front[3]));
  let background = [255,255,255];
  const ancestors = [];
  for (let node = element; node; node = node.parentElement) ancestors.unshift(node);
  for (const node of ancestors) background = over(parse(getComputedStyle(node).backgroundColor), background);
  const style = getComputedStyle(element, pseudo || null);
  const foreground = over(parse(style.color), background);
  const luminance = color => color.map(n=>n/255).map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4)
    .reduce((sum,n,i)=>sum+n*[0.2126,0.7152,0.0722][i],0);
  const a = luminance(foreground), b = luminance(background);
  return {color:style.color,background:background.map(n=>Math.round(n)),fontSize:style.fontSize,
    ratio:Number(((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)).toFixed(2)),
    text:(element.value || element.innerText || element.getAttribute('aria-label') || '').slice(0,90)};
}"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser")
    parser.add_argument("--launch-config", type=Path)
    parser.add_argument("--assets", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "tests" / "appearance-artifacts")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(QuietHandler, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    results, errors, api_requests, blocked_requests, contrasts, screenshots = [], [], [], [], [], []
    launch = {"headless": True}
    if args.launch_config:
        config = json.loads(args.launch_config.read_text())
        launch.update(executable_path=config["executablePath"], args=[arg for arg in config["args"] if arg != "--disable-web-security"])
    if args.browser:
        launch["executable_path"] = args.browser
        launch.setdefault("args", ["--no-sandbox", "--disable-dev-shm-usage"])

    def passed(name, **evidence):
        item = {"scenario": name, "status": "passed", **evidence}
        results.append(item)
        print(json.dumps(item, ensure_ascii=False), flush=True)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(**launch)
        context = browser.new_context(viewport={"width": 390, "height": 844}, color_scheme="light",
                                      timezone_id="Asia/Ho_Chi_Minh", locale="vi-VN", service_workers="block")
        context.add_init_script("""if (!localStorage.getItem('__timetrack_appearance_qa_seeded')) {
          localStorage.setItem('timetrack_db_v2', %s);
          localStorage.setItem('__timetrack_appearance_qa_seeded', '1');
        }""" % json.dumps(json.dumps(fixture(), ensure_ascii=False)))

        def route_request(route):
            url, method = route.request.url, route.request.method
            parsed = urlparse(url)
            if url.startswith(origin):
                if parsed.path.startswith("/api/"):
                    api_requests.append({"method": method, "path": parsed.path})
                    if method == "GET" and parsed.path == "/api/google-session":
                        route.fulfill(json={"connected": False, "email": ""})
                    else:
                        route.fulfill(status=401, json={"error": "Synthetic local QA: no account"})
                else:
                    route.continue_()
                return
            assets = args.assets
            if assets:
                if parsed.hostname == "cdn.tailwindcss.com" and (assets / "tailwind.css").exists():
                    css = (assets / "tailwind.css").read_text()
                    route.fulfill(content_type="application/javascript", body=
                                  "{const s=document.createElement('style');s.textContent=" + json.dumps(css) + ";document.head.append(s);}")
                    return
                if "/npm/chart.js" in url and (assets / "chart.js").exists():
                    route.fulfill(path=str(assets / "chart.js"), content_type="application/javascript")
                    return
                name = "fontawesome.css" if parsed.path.endswith("/css/all.min.css") else Path(parsed.path).name
                if parsed.hostname == "cdnjs.cloudflare.com" and (assets / name).is_file():
                    route.fulfill(path=str(assets / name), content_type="text/css" if name.endswith(".css") else "font/woff2")
                    return
            blocked_requests.append(url)
            route.abort()

        context.route("**/*", route_request)
        page = context.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.clock.set_fixed_time(datetime(2026, 12, 23, 3, 0, tzinfo=timezone.utc))

        def capture(name, full_page=False):
            path = args.output / name
            page.screenshot(path=str(path), full_page=full_page, animations="disabled", timeout=20000)
            screenshots.append(str(path.resolve()))

        def assert_theme(theme):
            expect(page.locator("html")).to_have_attribute("data-theme", theme)
            assert page.locator("html").evaluate("e => getComputedStyle(e).colorScheme") == theme

        def open_settings():
            page.locator("#settingsButton").click()
            dialog = page.locator("#settingsDialog")
            expect(dialog).to_be_visible()
            assert dialog.evaluate("e => e instanceof HTMLDialogElement && e.open")
            assert dialog.evaluate("e => e.contains(document.activeElement)")
            return dialog

        def close_settings():
            page.keyboard.press("Escape")
            expect(page.locator("#settingsDialog")).not_to_be_visible()
            expect(page.locator("#settingsButton")).to_be_focused()

        def choose_theme(mode):
            page.locator(f'.tt-theme-options [data-theme-choice="{mode}"]').click()

        def no_overflow(label):
            width = page.evaluate("({viewport:innerWidth,document:document.documentElement.scrollWidth})")
            assert width["document"] <= width["viewport"], {"label": label, **width}
            return width

        def fits_viewport(locator, label):
            box = locator.bounding_box()
            viewport = page.viewport_size
            assert box and box["x"] >= -1 and box["x"] + box["width"] <= viewport["width"] + 1, {"label": label, "box": box, "viewport": viewport}
            assert box["y"] >= -1 and box["y"] + box["height"] <= viewport["height"] + 1, {"label": label, "box": box, "viewport": viewport}
            return box

        def contrast(locator, name, minimum=4.5, pseudo=None):
            sample = locator.evaluate(CONTRAST_SCRIPT, pseudo)
            sample.update(name=name, theme=page.locator("html").get_attribute("data-theme"), minimum=minimum)
            contrasts.append(sample)
            assert sample["ratio"] >= minimum, sample
            return sample["ratio"]

        def sticky_header(label):
            page.wait_for_function("""() => Math.abs(parseFloat(getComputedStyle(document.querySelector('body > div > nav')).top) - document.querySelector('#appHeader').getBoundingClientRect().height) <= 1""")
            page.evaluate("scrollTo(0, 500)")
            page.wait_for_function("""() => {
              const head=document.querySelector('#appHeader').getBoundingClientRect();
              const nav=document.querySelector('body > div > nav').getBoundingClientRect();
              return Math.abs(nav.top-head.bottom)<=1;
            }""")
            result = page.evaluate("""() => ({
              headerHeight:document.querySelector('#appHeader').getBoundingClientRect().height,
              headerBottom:document.querySelector('#appHeader').getBoundingClientRect().bottom,
              navTop:document.querySelector('body > div > nav').getBoundingClientRect().top,
              scrollY
            })""")
            expect(page.locator("#settingsButton")).to_be_in_viewport()
            expect(page.locator("#themeQuickToggle")).to_be_in_viewport()
            page.evaluate("scrollTo(0, 0)")
            return {"layout": label, **result}

        def unchanged_data(raw, memory):
            assert page.evaluate("localStorage.getItem('timetrack_db_v2')") == raw, "Appearance controls changed persisted work data"
            assert page.evaluate("JSON.stringify(db)") == memory, "Appearance controls changed in-memory work data"

        try:
            page.goto(origin, wait_until="load", timeout=20000)
            assert page.evaluate("typeof Chart") == "function"
            expect(page.locator("#appHeader")).to_be_visible()
            expect(page.locator("#settingsButton")).to_be_visible()
            expect(page.locator("#themeQuickToggle")).to_be_visible()
            expect(page.locator("#headerDetails")).not_to_be_visible()
            expect(page.locator("html")).to_have_attribute("data-compact-header", "true")
            assert_theme("light")
            baseline_raw = page.evaluate("localStorage.getItem('timetrack_db_v2')")
            baseline_memory = page.evaluate("JSON.stringify(db)")
            passed("default follows light system with compact header; real assets loaded", browser=browser.version)

            page.locator("#nav-planner").click()
            expect(page.get_by_role("heading", name="Kế hoạch của tôi")).to_be_visible()
            for selector in ["details.tt-plan-summary", "details.tt-plan-filter-details"]:
                details = page.locator(selector)
                expect(details).to_have_count(1)
                assert not details.evaluate("e => e.open"), selector
                details.locator(":scope > summary").click()
                assert details.evaluate("e => e.open"), selector
                details.locator(":scope > summary").click()
                assert not details.evaluate("e => e.open"), selector
            contrast(page.get_by_role("heading", name="Kế hoạch của tôi"), "planner heading light", minimum=3)
            contrast(page.get_by_role("button", name="Hoàn thiện hồ sơ thầu", exact=True), "task title light")
            capture("appearance-light-planner-390.png")
            passed("planner overview and filters collapse by default and reopen", width=no_overflow("light planner"))

            dialog = open_settings()
            fits_viewport(dialog, "light settings 390")
            choose_theme("light")
            page.emulate_media(color_scheme="dark")
            assert_theme("light")
            capture("appearance-light-settings-390.png")
            choose_theme("dark")
            assert_theme("dark")
            page.emulate_media(color_scheme="light")
            assert_theme("dark")
            contrast(dialog.locator("h2"), "settings heading dark", minimum=3)
            contrast(page.locator('.tt-theme-options [data-theme-choice="dark"]'), "selected theme dark")
            capture("appearance-dark-settings-390.png")
            close_settings()
            contrast(page.get_by_role("button", name="Hoàn thiện hồ sơ thầu", exact=True), "task title dark")
            capture("appearance-dark-planner-390.png")
            passed("explicit light/dark ignore OS changes; native dialog focus returns")

            open_settings()
            choose_theme("system")
            assert_theme("light")
            page.emulate_media(color_scheme="dark")
            assert_theme("dark")
            page.emulate_media(color_scheme="light")
            assert_theme("light")
            close_settings()
            focused_task = page.locator('[data-plan-id="appearance-plan-1"] .tt-plan-checkbox').first
            focused_task.focus()
            page.emulate_media(color_scheme="dark")
            assert_theme("dark")
            expect(focused_task).to_be_focused()
            assert page.evaluate("dailyPieChartInstance.options.color === TimeTrackAppearance.chartColors().text")
            unchanged_data(baseline_raw, baseline_memory)
            passed("system theme change preserves task focus and refreshes existing chart colors")
            page.reload(wait_until="load")
            assert_theme("dark")
            open_settings()
            choose_theme("dark")
            close_settings()
            page.locator("#themeQuickToggle").click()
            assert_theme("light")
            page.reload(wait_until="load")
            assert_theme("light")
            page.locator("#themeQuickToggle").click()
            assert_theme("dark")
            page.emulate_media(color_scheme="light")
            page.reload(wait_until="load")
            assert_theme("dark")
            assert page.evaluate("!!JSON.parse(localStorage.getItem('timetrack_appearance_v1'))")
            unchanged_data(baseline_raw, baseline_memory)
            passed("system follows media and survives reload; quick toggle persists explicit theme; work data unchanged")

            for tab in ["logs", "analytics", "planner"]:
                page.locator(f"#nav-{tab}").click()
                page.reload(wait_until="load")
                expect(page.locator(f"#tab-{tab}")).to_be_visible()
                assert page.evaluate("JSON.parse(localStorage.getItem('timetrack_appearance_v1')).lastTab") == tab
            unchanged_data(baseline_raw, baseline_memory)
            passed("last selected tab persists across reload without work-data writes")

            compact_layout = sticky_header("compact")
            open_settings()
            page.locator("#compactHeaderToggle").uncheck()
            expect(page.locator("html")).to_have_attribute("data-compact-header", "false")
            close_settings()
            expect(page.locator("#headerDetails")).to_be_visible()
            expanded_layout = sticky_header("expanded")
            assert expanded_layout["headerHeight"] > compact_layout["headerHeight"] + 40
            capture("appearance-dark-expanded-header-390.png")
            page.reload(wait_until="load")
            expect(page.locator("#headerDetails")).to_be_visible()
            open_settings()
            page.locator("#compactHeaderToggle").check()
            close_settings()
            page.reload(wait_until="load")
            expect(page.locator("#headerDetails")).not_to_be_visible()
            expect(page.locator("html")).to_have_attribute("data-compact-header", "true")
            sticky_header("compact after reload")
            passed("compact header persists; sticky nav tracks both heights; settings stays reachable", compact=compact_layout, expanded=expanded_layout)

            viewport_checks = []
            for width, height in [(390, 844), (360, 800), (768, 1024), (360, 420), (390, 360)]:
                page.set_viewport_size({"width": width, "height": height})
                no_overflow(f"planner {width}x{height}")
                dialog = open_settings()
                box = fits_viewport(dialog, f"settings {width}x{height}")
                no_overflow(f"settings {width}x{height}")
                if width == 360 and height == 420:
                    capture("appearance-dark-settings-360x420.png")
                controls = dialog.locator("button:visible, a:visible, input:visible")
                assert controls.count() >= 5
                last = controls.last
                last.scroll_into_view_if_needed()
                expect(last).to_be_in_viewport()
                viewport_checks.append({"viewport": f"{width}x{height}", "dialog": box})
                close_settings()
            passed("settings fits phone/tablet and short keyboard-like viewports; controls scroll into view", checks=viewport_checks)

            page.set_viewport_size({"width": 360, "height": 800})
            dialog = open_settings()
            # Check availability without clicking account, file, or export actions.
            for pattern in [r"Đăng nhập Google", r"Xuất", r"Nhập"]:
                controls = dialog.get_by_role("button", name=re.compile(pattern))
                assert controls.count() > 0, f"Missing settings action: {pattern}"
                control = controls.first
                control.scroll_into_view_if_needed()
                expect(control).to_be_visible()
                expect(control).to_be_in_viewport()
            close_settings()
            passed("account, import, and export actions remain reachable in compact mode")

            # Exercise only the local account UI with a synthetic connected state.
            # No sign-in, sync, account-switch, or Drive write button is clicked.
            page.evaluate("serverDriveConnected = true; activeDriveEmail = 'appearance-qa@example.test'; refreshDriveUI();")
            open_settings()
            page.locator('#settingsDriveMoreButton').click()
            expect(page.locator('#settingsDialog')).not_to_be_visible()
            expect(page.locator('#drivePanel')).to_be_visible()
            drive_close = page.get_by_role('button', name='Đóng tùy chọn Drive', exact=True)
            expect(drive_close).to_be_focused()
            drive_close.click()
            expect(page.locator('#drivePanel')).not_to_be_visible()
            expect(page.locator('#settingsButton')).to_be_focused()
            page.evaluate("serverDriveConnected = false; activeDriveEmail = ''; refreshDriveUI();")
            unchanged_data(baseline_raw, baseline_memory)
            passed("settings hands focus to Drive options and returns to toolbar without account requests")

            page.get_by_role("button", name="Thêm việc", exact=True).click()
            editor = page.locator("dialog.tt-plan-dialog[open]")
            fits_viewport(editor, "dark planner editor 360")
            title_field = editor.get_by_label("Tên công việc *", exact=True)
            title_field.fill("Kiểm tra khả năng đọc vào buổi tối")
            notes_field = editor.get_by_label("Ghi chú", exact=True)
            notes_field.fill("Nội dung phải nhìn rõ trên nền tối.")
            contrast(title_field, "planner title input dark")
            contrast(notes_field, "planner notes textarea dark")
            contrast(editor.get_by_label("Mức ưu tiên", exact=True), "planner select dark")
            contrast(editor.get_by_label("Dự kiến (phút)", exact=True), "planner input placeholder dark", pseudo="::placeholder")
            capture("appearance-dark-editor-360.png")
            editor.get_by_role("button", name="Đóng cửa sổ công việc", exact=True).click()
            expect(editor).to_have_count(0)
            passed("dark planner editor fields and placeholders readable; dialog fits 360px")

            page.locator('[data-plan-id="appearance-plan-1"]').get_by_role("button", name="Ghi thời gian", exact=True).click()
            log_modal = page.locator("#logModal")
            expect(log_modal).to_be_visible()
            page.locator("#logDurationInput").fill("45p")
            for selector, name in [("#logNote", "log note input"), ("#logCategory", "log category select"),
                                   ("#logDurationInput", "log duration input"), ("#logStartDate", "log date input"),
                                   ("#logStartTimeBtn", "log time button")]:
                contrast(page.locator(selector), name + " dark")
            contrast(page.locator("#logNote"), "log placeholder dark", pseudo="::placeholder")
            no_overflow("dark log modal")
            capture("appearance-dark-log-modal-360.png")
            log_modal.get_by_role("button", name="Hủy", exact=True).click()
            expect(log_modal).not_to_be_visible()
            unchanged_data(baseline_raw, baseline_memory)
            passed("dark log fields readable; cancelled editors preserve work data")

            assert not errors, errors
            assert all(request == {"method": "GET", "path": "/api/google-session"} for request in api_requests), api_requests
            assert not blocked_requests, blocked_requests
            passed("no browser runtime errors; only disconnected GET session API; no work-data mutation", contrast_samples=len(contrasts))
        except Exception as error:
            results.append({"status": "failed", "error": str(error)})
            try:
                capture("appearance-failure.png")
            except Exception as screenshot_error:
                print("Failure screenshot unavailable:", screenshot_error, flush=True)
            raise
        finally:
            report = {"results": results, "page_errors": errors, "api_requests": api_requests,
                      "blocked_requests": blocked_requests, "contrast_samples": contrasts,
                      "screenshots": screenshots, "origin": origin, "browser": browser.version,
                      "scope": "Synthetic local data and cached real CDN assets; no account, Drive, deployment, or service-worker test"}
            (args.output / "appearance-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
            context.close()
            browser.close()
            server.shutdown()
    print(f"PASS: {len(results)} appearance scenarios; artifacts: {args.output}", flush=True)


if __name__ == "__main__":
    main()
