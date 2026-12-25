#!/usr/bin/env python3
"""Local-only browser regression for TimeTrack planning.

Requires Python playwright and Chromium. Run from any directory:
  python3 tests/planner-browser.py --browser /path/to/chromium
Optional --assets directory can contain compiled tailwind.css, chart.js,
fontawesome.css and Font Awesome woff2 files when the CDN is unavailable.
All storage and API responses are synthetic in a fresh browser context.
"""
import argparse
import functools
import http.server
import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser")
    parser.add_argument("--launch-config", type=Path)
    parser.add_argument("--assets", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "tests" / "browser-artifacts")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    results, errors, remote_requests = [], [], []
    launch = {"headless": True}
    if args.launch_config:
        cfg = json.loads(args.launch_config.read_text())
        launch.update(executable_path=cfg["executablePath"], args=[arg for arg in cfg["args"] if arg != "--disable-web-security"])
    if args.browser:
        launch["executable_path"] = args.browser
        launch.setdefault("args", ["--no-sandbox", "--disable-dev-shm-usage"])
    fixture = {"logs": [], "plans": [], "categories": {
        "Làm việc": ["Kiểm tra hiện trường", "Làm hồ sơ thầu", "Xem tin nhắn nhóm"],
        "Cá nhân": ["Đọc sách", "Tập thể dục"]
    }}

    def passed(name, **evidence):
        item = {"scenario": name, "status": "passed", **evidence}
        results.append(item)
        print(json.dumps(item, ensure_ascii=False), flush=True)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(**launch)
        context = browser.new_context(viewport={"width": 768, "height": 1024},
                                      timezone_id="Asia/Ho_Chi_Minh", locale="vi-VN",
                                      service_workers="block")
        context.add_init_script("""if (!localStorage.getItem('__timetrack_qa_seeded')) {
          localStorage.setItem('timetrack_db_v2', %s);
          localStorage.setItem('__timetrack_qa_seeded', '1');
        }""" % json.dumps(json.dumps(fixture, ensure_ascii=False)))

        def route_request(route):
            url = route.request.url
            parsed = urlparse(url)
            if url.startswith(origin):
                if parsed.path.startswith("/api/"):
                    remote_requests.append(parsed.path)
                    if parsed.path == "/api/google-session":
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
            route.continue_()

        context.route("**/*", route_request)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(6000)
        # Fix only Date; leave animation frames/timers real for layout and capture.
        page.clock.set_fixed_time(datetime(2026, 12, 23, 3, 0, tzinfo=timezone.utc))
        def capture(name):
            page.screenshot(path=str(args.output / name), full_page=True,
                            animations="disabled", timeout=20000)
        try:
            page.goto(origin, wait_until="load", timeout=20000)
            page.locator("#nav-planner").click()
            expect(page.get_by_role("heading", name="Kế hoạch của tôi")).to_be_visible()
            assert page.evaluate("typeof Chart") == "function"
            assert page.locator("#tab-logs").evaluate("e => getComputedStyle(e).display") == "none"
            passed("app boots with actual Chart.js and compiled Tailwind", browser=browser.version)

            def create(title, date="2026-12-23", repeat="none", steps=False):
                page.get_by_role("button", name="Thêm việc", exact=True).click()
                dialog = page.locator("dialog[open]")
                dialog.get_by_label("Tên công việc *", exact=True).fill(title)
                dialog.get_by_label("Ngày thực hiện", exact=True).fill(date)
                dialog.get_by_label("Ghi chú", exact=True).fill("Dữ liệu thử nghiệm cục bộ — kiểm tra quy trình công việc.")
                dialog.get_by_label("Dự kiến (phút)", exact=True).fill("90")
                dialog.get_by_label("Mức ưu tiên", exact=True).select_option("high")
                dialog.get_by_label("Công việc cụ thể", exact=True).select_option("Làm hồ sơ thầu")
                dialog.get_by_label("Lặp lại công việc", exact=True).select_option(repeat)
                if steps:
                    dialog.get_by_role("button", name="Thêm bước", exact=True).click()
                    dialog.get_by_label("Nội dung bước 1", exact=True).fill("Kiểm tra tài liệu")
                    dialog.get_by_role("button", name="Thêm bước", exact=True).click()
                    dialog.get_by_label("Nội dung bước 2", exact=True).fill("Gửi báo cáo")
                dialog.get_by_role("button", name="Lưu công việc", exact=True).click()
                expect(page.locator("dialog[open]")).to_have_count(0)
                return page.evaluate("title => db.plans.find(t => t.title === title && !t.deletedAt).id", title)

            main_id = create("Hoàn thiện hồ sơ thầu", steps=True)
            card = page.locator(f'[data-plan-id="{main_id}"]')
            expect(card).to_be_visible()
            card.locator("details > summary").click()
            card.get_by_label("Kiểm tra tài liệu", exact=True).check()
            expect(card.locator("details > summary")).to_have_text("1/2 bước hoàn thành")
            card.get_by_role("button", name="Sửa Hoàn thiện hồ sơ thầu", exact=True).click()
            page.locator("dialog[open]").get_by_label("Dự kiến (phút)", exact=True).fill("120")
            page.locator("dialog[open]").get_by_role("button", name="Lưu công việc", exact=True).click()
            assert page.evaluate("id => db.plans.find(t => t.id === id).estimateMinutes", main_id) == 120
            passed("create, edit, checklist steps", plan_id=main_id)

            card.get_by_label("Hoàn thành: Hoàn thiện hồ sơ thầu", exact=True).check()
            assert page.evaluate("id => db.plans.find(t => t.id === id).status", main_id) == "done"
            page.locator(".tt-plan-completed > summary").click()
            card.get_by_label("Hoàn thành: Hoàn thiện hồ sơ thầu", exact=True).uncheck()
            assert page.evaluate("id => db.plans.find(t => t.id === id).status", main_id) == "todo"
            passed("complete and reopen")

            repeat_id = create("Kiểm tra tin nhắn nhóm", repeat="daily")
            repeat_card = page.locator(f'[data-plan-id="{repeat_id}"]')
            repeat_card.get_by_label("Hoàn thành: Kiểm tra tin nhắn nhóm", exact=True).check()
            if not page.locator(".tt-plan-completed").evaluate("e => e.open"):
                page.locator(".tt-plan-completed > summary").click()
            repeat_card.get_by_label("Hoàn thành: Kiểm tra tin nhắn nhóm", exact=True).uncheck()
            repeat_card.get_by_label("Hoàn thành: Kiểm tra tin nhắn nhóm", exact=True).check()
            successors = page.evaluate("id => db.plans.filter(t => t.generatedFrom === id)", repeat_id)
            assert len(successors) == 1 and successors[0]["plannedDate"] == "2026-12-24"
            passed("daily repeat generates once after reopen/recomplete", successor_count=len(successors))

            delete_id = create("Công việc sẽ xóa")
            page.locator(f'[data-plan-id="{delete_id}"]').get_by_role("button", name="Sửa Công việc sẽ xóa", exact=True).click()
            page.once("dialog", lambda dialog: dialog.accept())
            page.locator("dialog[open]").get_by_role("button", name="Xóa công việc", exact=True).click()
            assert page.evaluate("id => !!db.plans.find(t => t.id === id).deletedAt", delete_id)
            expect(page.locator(f'[data-plan-id="{delete_id}"]')).to_have_count(0)
            passed("delete task leaves sync tombstone")

            page.locator('[data-plan-view="inbox"]').click()
            page.get_by_label("Tên công việc thêm nhanh", exact=True).fill("Ý tưởng chưa xếp lịch")
            page.get_by_label("Lưu công việc thêm nhanh", exact=True).click()
            expect(page.get_by_role("button", name="Ý tưởng chưa xếp lịch", exact=True)).to_be_visible()
            assert page.evaluate("db.plans.find(t => t.title === 'Ý tưởng chưa xếp lịch').plannedDate") == ""
            passed("quick add in unscheduled inbox")

            # Additional synthetic fixtures isolate date-range behavior from editing behavior.
            ids = page.evaluate("""() => {
              const definitions = [
                {title:'Kế hoạch tuần', plannedDate:'2026-12-25'},
                {title:'Đối soát tháng', plannedDate:'2026-12-29'},
                {title:'Mục tiêu đầu năm', plannedDate:'2026-01-05',status:'done'},
                {title:'Kế hoạch năm sau', plannedDate:'2027-01-05'}
              ];
              const added=definitions.map(t=>PlannerCore.createTask({...t,category:'Làm việc'}));
              db.plans.push(...added);saveData();TimeTrackPlanner.render();
              return Object.fromEntries(added.map(t=>[t.title,t.id]));
            }""")
            for mode, present, absent in [
                ("day", [main_id], [ids["Kế hoạch tuần"], ids["Đối soát tháng"]]),
                ("week", [main_id, ids["Kế hoạch tuần"]], [ids["Đối soát tháng"]]),
                ("month", [main_id, ids["Kế hoạch tuần"], ids["Đối soát tháng"]], [ids["Mục tiêu đầu năm"]]),
                ("year", [main_id, ids["Kế hoạch tuần"], ids["Đối soát tháng"], ids["Mục tiêu đầu năm"]], [ids["Kế hoạch năm sau"]])
            ]:
                page.locator(f'[data-plan-mode="{mode}"]').click()
                for tid in present:
                    expect(page.locator(f'[data-plan-id="{tid}"]')).to_have_count(1)
                for tid in absent:
                    expect(page.locator(f'[data-plan-id="{tid}"]')).to_have_count(0)
                passed(mode + " range filtering")

            page.locator('[data-plan-mode="day"]').click()
            card.get_by_role("button", name="Ghi thời gian", exact=True).click()
            expect(page.locator("#logModal")).to_be_visible()
            expect(page.locator("#logPlanId")).to_have_value(main_id)
            expect(page.locator("#logPlanContext")).to_contain_text("Hoàn thiện hồ sơ thầu")
            expect(page.locator("#logSubCategory")).to_have_value("Làm hồ sơ thầu")
            page.locator("#logDurationInput").fill("45p")
            page.locator("#logForm").get_by_role("button", name="Lưu lại", exact=True).click()
            expect(page.locator("#logModal")).not_to_be_visible()
            assert page.evaluate("id => PlannerCore.taskActualMinutes(id, db.logs)", main_id) == 45
            assert page.evaluate("id => db.plans.find(t=>t.id===id).status", main_id) == "doing"
            assert page.evaluate("id => db.logs.some(l=>l.planId===id)", main_id)
            expect(card).to_contain_text("45 phút")
            passed("record actual time preserves planId and updates status", actual_minutes=45)

            page.reload(wait_until="load", timeout=20000)
            page.locator("#nav-planner").click()
            assert page.evaluate("id => db.plans.find(t=>t.id===id).steps[0].done", main_id)
            assert page.evaluate("id => PlannerCore.taskActualMinutes(id, db.logs)", main_id) == 45
            assert page.evaluate("id => db.plans.filter(t=>t.generatedFrom===id).length", repeat_id) == 1
            passed("reload persists tasks, checklist, recurrence, linked actual duration")

            # Keep the comparisons and recurring card visible in the screenshots.
            page.locator('[data-plan-mode="week"]').click()
            capture("planner-tablet-768.png")
            page.set_viewport_size({"width": 360, "height": 800})
            page.locator('[data-plan-mode="day"]').click()
            width = page.evaluate("({viewport:innerWidth,document:document.documentElement.scrollWidth})")
            assert width["document"] <= width["viewport"], width
            capture("planner-mobile-360.png")
            page.get_by_role("button", name="Thêm việc", exact=True).click()
            dialog = page.locator("dialog[open]")
            box = dialog.bounding_box()
            assert box and box["x"] >= 0 and box["x"] + box["width"] <= 361, box
            assert box["y"] >= 0 and box["y"] + box["height"] <= 801, box
            dialog.get_by_label("Tên công việc *", exact=True).fill("Kiểm tra màn hình điện thoại")
            dialog.get_by_label("Dự kiến (phút)", exact=True).fill("30")
            dialog.get_by_role("button", name="Thêm bước", exact=True).click()
            dialog.get_by_label("Nội dung bước 1", exact=True).fill("Thao tác được bằng màn hình nhỏ")
            capture("planner-editor-mobile-360.png")
            dialog.get_by_role("button", name="Lưu công việc", exact=True).click()
            expect(page.get_by_role("button", name="Kiểm tra màn hình điện thoại", exact=True)).to_be_visible()
            for mode in ["week", "month", "year"]:
                page.locator(f'[data-plan-mode="{mode}"]').click()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), mode
            capture("planner-year-mobile-360.png")
            page.evaluate("window.scrollTo(0, 700)")
            nav_layout = page.evaluate("""() => ({
                headerBottom: document.querySelector('body > div > header').getBoundingClientRect().bottom,
                navTop: document.querySelector('body > div > nav').getBoundingClientRect().top
            })""")
            assert nav_layout["navTop"] >= nav_layout["headerBottom"] - 1, nav_layout
            passed("360px mobile layout, modal scrolling, save, all range views", document_width=width["document"], dialog_box=box)
            assert not errors, errors
            assert all(path == "/api/google-session" for path in remote_requests), remote_requests
            passed("no browser runtime errors; no real account or write API contacted")
        except Exception as error:
            results.append({"status": "failed", "error": str(error)})
            try:
                capture("failure.png")
            except Exception as screenshot_error:
                print("Failure screenshot unavailable:", screenshot_error, flush=True)
            raise
        finally:
            report = {"results": results, "page_errors": errors, "api_requests": remote_requests,
                      "origin": origin, "browser": browser.version,
                      "assets": "Real Chart.js and precompiled Tailwind when supplied; no chart or DOM stubs",
                      "scope": "Synthetic local data only; no Google login, live Drive, or service-worker offline test"}
            (args.output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
            context.close()
            browser.close()
            server.shutdown()
    print(f"PASS: {len(results)} browser scenarios; artifacts: {args.output}", flush=True)


if __name__ == "__main__":
    main()
