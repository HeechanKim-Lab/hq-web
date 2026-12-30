"""End-to-end tests against the production build, a fake GitHub and a fake Gemini."""
import json, time, urllib.request, urllib.error, subprocess, os, sys, re
from datetime import date, datetime, timedelta, timezone
from playwright.sync_api import sync_playwright, expect

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "screenshots")
os.makedirs(OUT, exist_ok=True)
TODAY = datetime.now(timezone(timedelta(hours=9))).date()  # Asia/Seoul
MON = TODAY - timedelta(days=TODAY.weekday())
WEEK = TODAY.isocalendar()[1]
NEXT_WEEK = (MON + timedelta(days=7)).isocalendar()[1]
month_label = lambda d: d.strftime("%B %Y")
QPCR_DAY = MON + timedelta(days=4)
NEXT_MONTH = (QPCR_DAY.replace(day=1) + timedelta(days=32)).replace(day=1)

LOCAL = "http://localhost:3200"
CLOUD = "http://localhost:3201"
DEMO = "http://localhost:3202"
FEED_KEY = "feedkey-0123456789abcdef"
results = []

MOCK = "http://127.0.0.1:4010"


def state():
    return json.load(urllib.request.urlopen("http://127.0.0.1:4010/__state"))

def wait_until(fn, timeout=10, msg="condition"):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if fn():
                return
        except Exception:
            pass
        time.sleep(0.2)
    raise AssertionError(f"timed out waiting for {msg}")

def item_by_title(title):
    s = state()
    iss = next(i for i in s["issues"].values() if i["title"] == title)
    return iss, next(i for i in s["items"].values() if i["issue"] == iss["number"])

def check(name, fn):
    try:
        fn(); results.append(("PASS", name, ""))
    except Exception as e:
        results.append(("FAIL", name, ((str(e) or repr(e)).splitlines() or [repr(e)])[0][:300]))

def seal(obj, secret):
    # same format as lib/session.js: base64url(iv | tag | aes-256-gcm(json))
    js = f"""
const {{createCipheriv,createHash,randomBytes}}=require('crypto');
const k=createHash('sha256').update({json.dumps(secret)}).digest();const iv=randomBytes(12);
const c=createCipheriv('aes-256-gcm',k,iv);const b=Buffer.concat([c.update(JSON.stringify({json.dumps(obj)}),'utf8'),c.final()]);
process.stdout.write(Buffer.concat([iv,c.getAuthTag(),b]).toString('base64url'));"""
    return subprocess.check_output(["node", "-e", js]).decode()

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 900})
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    # ---------- board
    def board_loads():
        pg.goto(LOCAL + "/")
        expect(pg.get_by_role("heading", name="Board")).to_be_visible()
        for col in ["Todo", "In progress", "In review", "Done"]:
            expect(pg.get_by_role("region", name=col)).to_be_visible()
        expect(pg.get_by_text("qPCR: UPF2 on F1 cDNA")).to_be_visible()
        assert pg.get_by_text("(untitled)").count() == 0, "deleted-issue placeholder shown"
        expect(pg.get_by_role("region", name="Done").get_by_text("LinDA on ITS2 counts")).to_be_visible()
    check("Board: columns, cards, no placeholder card", board_loads)

    def board_filter():
        pg.get_by_role("navigation", name="Filter by area").get_by_role("link", name="Dry lab").click()
        pg.wait_for_url("**/?area=dry")
        expect(pg.get_by_text("Re-run QIIME2 denoising")).to_be_visible()
        expect(pg.get_by_text("qPCR: UPF2 on F1 cDNA")).to_have_count(0)
        pg.get_by_role("navigation", name="Filter by area").get_by_role("link", name="All").click()
        pg.wait_for_url(LOCAL + "/")
    check("Board: area filter", board_filter)

    def board_overdue_label():
        card = pg.locator("article", has_text="Order TURBO DNase")
        expect(card.locator(".due.overdue")).to_be_visible()
    check("Board: overdue task is marked late", board_overdue_label)

    def status_change():
        before = state()["dispatches"]
        card = pg.locator("article", has_text="Algorithm HW 5")
        card.get_by_role("combobox").select_option("Done")
        expect(pg.get_by_role("region", name="Done").get_by_text("Algorithm HW 5")).to_be_visible(timeout=10000)
        wait_until(lambda: item_by_title("Algorithm HW 5")[0]["state"] == "CLOSED", msg="issue closed")
        wait_until(lambda: state()["dispatches"] == before + 1, msg="calendar refresh")
    check("Board: status → Done closes the issue and refreshes the calendar", status_change)

    def status_reopen():
        card = pg.locator("article", has_text="Algorithm HW 5")
        card.get_by_role("combobox").select_option("In progress")
        expect(pg.get_by_role("region", name="In progress").get_by_text("Algorithm HW 5")).to_be_visible(timeout=10000)
        wait_until(lambda: item_by_title("Algorithm HW 5")[0]["state"] == "OPEN", msg="issue reopened")
        wait_until(lambda: item_by_title("Algorithm HW 5")[1]["values"]["Status"] == "In progress", msg="status saved")
    check("Board: moving back reopens the issue", status_reopen)

    def done_fold():
        done = pg.get_by_role("region", name="Done")
        expect(done.locator("article")).to_have_count(5)
        btn = done.get_by_role("button", name=re.compile(r"Show \d+ more"))
        n = int(re.search(r"\d+", btn.inner_text()).group())
        btn.click()
        expect(done.locator("article")).to_have_count(5 + n)
        done.get_by_role("button", name="Show fewer").click()
        expect(done.locator("article")).to_have_count(5)
    check("Board: Done shows 5, folds the rest", done_fold)

    def timers():
        rna = pg.locator("article", has_text="RNA extraction F2 lines")
        stop = rna.get_by_role("button", name=re.compile("Stop timer"))
        expect(stop).to_have_attribute("aria-pressed", "true")
        expect(stop).to_contain_text("1:30:")
        stop.click()
        expect(rna.get_by_role("button", name=re.compile("Start timer"))).to_be_visible(timeout=10000)
        # the button flips at once; GitHub is updated just after
        wait_until(lambda: item_by_title("RNA extraction F2 lines")[1]["values"].get("Spent"), msg="Spent saved")
        s = state()
        it = [i for i in s["items"].values() if i["issue"] and s["issues"][str(i["issue"])]["title"] == "RNA extraction F2 lines"][0]
        body = s["issues"][str(it["issue"])]["body"]
        assert '"log": {"' in body and '"timer"' not in body, body
        assert abs(it["values"].get("Spent", 0) - 1.5) < 0.02, it["values"]
        assert ["newfield", "Spent"] in s["log"], "Spent field not created"
        q = pg.locator("article", has_text="qPCR: UPF2 on F1 cDNA")
        q.get_by_role("button", name=re.compile("Start timer")).click()
        expect(pg.get_by_role("region", name="In progress").get_by_text("qPCR: UPF2 on F1 cDNA")).to_be_visible(timeout=10000)
        wait_until(lambda: '"timer"' in item_by_title("qPCR: UPF2 on F1 cDNA")[0]["body"], msg="qPCR timer saved")
        a = pg.locator("article", has_text="Algorithm HW 5")
        a.get_by_role("button", name=re.compile("Start timer")).click()
        expect(a.get_by_role("button", name=re.compile("Stop timer"))).to_be_visible(timeout=10000)
        wait_until(lambda: '"timer"' in item_by_title("Algorithm HW 5")[0]["body"], msg="Algorithm timer saved")
        wait_until(lambda: '"timer"' not in item_by_title("qPCR: UPF2 on F1 cDNA")[0]["body"], msg="qPCR timer stopped")
        expect(a.get_by_role("button", name=re.compile("Stop timer"))).to_be_enabled(timeout=10000)  # the save has finished
        pg.reload()
        expect(pg.locator("article", has_text="qPCR: UPF2 on F1 cDNA").get_by_role("button", name=re.compile("Start timer"))).to_be_visible()
        expect(pg.locator("article", has_text="Algorithm HW 5").get_by_role("button", name=re.compile("Stop timer"))).to_be_visible()
        pg.locator("article", has_text="Algorithm HW 5").get_by_role("button", name=re.compile("Stop timer")).click()
        expect(pg.locator("article", has_text="Algorithm HW 5").get_by_role("button", name=re.compile("Start timer"))).to_be_visible(timeout=10000)
    check("Timer: running clock, stop logs 1.5 h + creates Spent; starting one stops the other; Todo → In progress", timers)

    def timer_instant():
        row = pg.locator("article", has_text="Algorithm HW 5")
        expect(row.get_by_role("button", name=re.compile("Start timer"))).to_be_enabled(timeout=20000)  # earlier save finished
        urllib.request.urlopen(MOCK + "/__delay?ms=1500")
        try:
            t0 = time.time()
            row.get_by_role("button", name=re.compile("Start timer")).click()
            expect(row.locator(".timer.on")).to_be_visible(timeout=600)
            assert time.time() - t0 < 0.9, time.time() - t0
            # the clock never jumps back when the server's answer arrives (it saves the moment ▶ was pressed)
            secs, after = [], 0
            stop_btn = row.get_by_role("button", name=re.compile("Stop timer"))
            for _ in range(80):  # until the save (and the page refresh after it) is done, then a little longer
                m, sec = row.locator(".timer-clock").inner_text().split(":")[-2:]
                secs.append(int(m) * 60 + int(sec)); time.sleep(0.4)
                if stop_btn.is_enabled():
                    after += 1
                    if after > 5: break
            assert all(b >= a for a, b in zip(secs, secs[1:])), secs
            wait_until(lambda: '"timer"' in item_by_title("Algorithm HW 5")[0]["body"], timeout=20, msg="timer saved")
            stop = row.get_by_role("button", name=re.compile("Stop timer"))
            expect(stop).to_be_enabled(timeout=20000)
            t0 = time.time(); stop.click()
            expect(row.get_by_role("button", name=re.compile("Start timer"))).to_be_visible(timeout=600)
            wait_until(lambda: '"timer"' not in item_by_title("Algorithm HW 5")[0]["body"], timeout=20, msg="timer stopped on GitHub")
        finally:
            urllib.request.urlopen(MOCK + "/__delay?ms=0")
        pg.reload()
    check("Timer: start and stop show at once even when GitHub is slow", timer_instant)

    def wip_and_dnd():
        pg.goto(LOCAL + "/")
        prog = pg.get_by_role("region", name="In progress")
        review = pg.get_by_role("region", name="In review")
        expect(review.get_by_label("0 of 2")).to_be_visible()
        for title in ["qPCR: UPF2 on F1 cDNA", "Order TURBO DNase", "RNA extraction F2 lines"]:
            pg.locator("article", has_text=title).drag_to(review)
            expect(review.get_by_text(title)).to_be_visible(timeout=10000)
        over = review.get_by_label("3 of 2, over the limit")
        expect(over).to_have_class(re.compile("over"))
        expect(over.locator(".mix .dot.a-wet")).to_have_count(3)
        expect(review.get_by_text("Over the limit. Finish something")).to_be_visible()
        for title in ["qPCR: UPF2 on F1 cDNA", "Order TURBO DNase", "RNA extraction F2 lines"]:
            wait_until(lambda t=title: item_by_title(t)[1]["values"]["Status"] == "In review", msg=f"{title} saved")
        pg.reload()
        expect(pg.get_by_role("region", name="In review").get_by_label("3 of 2, over the limit")).to_be_visible()
        pg.goto(LOCAL + "/?area=dry")
        expect(pg.get_by_role("region", name="In review").get_by_label("3 of 2, over the limit")).to_be_visible()  # whole column, even when filtered
        pg.goto(LOCAL + "/")
    check("Board: drag and drop; whole-column WIP 3/2 turns red, counts all areas even when filtered", wip_and_dnd)

    # ---------- sprint
    def sprint_view():
        pg.get_by_role("navigation", name="Views").get_by_role("link", name="Sprint", exact=True).click()
        pg.wait_for_url("**/sprint")
        expect(pg.locator(".week-num")).to_have_text(str(WEEK))
        expect(pg.locator(".hours-big")).to_contain_text("h worked")
        expect(pg.locator(".hours-sub")).to_contain_text("of 8 h of planned tasks finished")  # 3 + 2 + 3 planned in W51
        expect(pg.get_by_text("Last week you finished")).to_be_visible()
        expect(pg.locator(".notice")).to_contain_text("no estimate")
    check("Sprint: week, hours, capacity, missing-estimate notice", sprint_view)

    def burnup_chart():
        fig = pg.locator("figure.burnup")
        expect(fig).to_be_visible()
        expect(fig.locator("svg")).to_have_attribute("aria-label", re.compile("Planned 8 h"))
        assert fig.locator("polyline.done").get_attribute("points"), "no done line"
    check("Sprint: burn-up chart with planned/done/worked lines", burnup_chart)

    def log_time():
        inp = pg.get_by_label("Log hours worked today on qPCR: UPF2 on F1 cDNA")
        inp.fill("1.25"); inp.press("Enter")
        expect(inp).to_have_value("", timeout=10000)
        wait_until(lambda: item_by_title("qPCR: UPF2 on F1 cDNA")[1]["values"].get("Spent") == 1.25, msg="Spent = 1.25")
        time.sleep(0.8)
        assert item_by_title("qPCR: UPF2 on F1 cDNA")[1]["values"].get("Spent") == 1.25, "logged twice"
        inp.fill("abc"); inp.press("Enter")
        expect(pg.get_by_role("alert").filter(has_text="Enter hours")).to_be_visible(timeout=10000)
        inp.fill("")
    check("Sprint: log hours by hand; nonsense refused", log_time)

    def estimate_ok():
        inp = pg.get_by_label("Estimate in hours for RNA extraction F2 lines")
        inp.fill("2.6"); inp.press("Enter")
        expect(inp).to_have_value("2.5", timeout=10000)  # rounded to quarter hours
        it = next(i for i in state()["items"].values() if i["issue"] and state()["issues"][str(i["issue"])]["title"] == "RNA extraction F2 lines")
        assert it["values"].get("Estimate") == 2.5, it["values"]
        expect(pg.locator(".hours-sub")).to_contain_text("of 10.5 h of planned tasks finished", timeout=10000)
    check("Sprint: estimate saves (rounded to ¼ h) and totals update", estimate_ok)

    def worked_column_aligned():
        running = pg.locator("tr", has_text="Algorithm HW 5")
        idle = pg.locator("tr", has_text="qPCR: UPF2 on F1 cDNA")
        running.get_by_role("button", name=re.compile("Start timer")).click()
        expect(running.locator(".timer.on")).to_be_visible(timeout=10000)
        expect(running.locator(".timer-clock")).to_contain_text(":")
        xr = running.locator(".logtime").bounding_box()["x"]; xi = idle.locator(".logtime").bounding_box()["x"]
        assert abs(xr - xi) < 1, (xr, xi)
        h = running.locator(".worked-h").bounding_box(); t = running.locator(".timer").bounding_box()
        assert h["x"] + h["width"] <= t["x"], (h, t)
        running.get_by_role("button", name=re.compile("Stop timer")).click()
        expect(running.get_by_role("button", name=re.compile("Start timer"))).to_be_visible(timeout=10000)
    check("Sprint: a running timer doesn't overlap the hours or shift the +h box", worked_column_aligned)

    def estimate_bad():
        inp = pg.get_by_label("Estimate in hours for qPCR: UPF2 on F1 cDNA")
        inp.fill("-4"); inp.press("Enter")
        expect(pg.get_by_role("alert").filter(has_text="between 0 and 200")).to_be_visible(timeout=10000)
        expect(inp).to_have_value("3")
    check("Sprint: invalid estimate is refused and rolled back", estimate_bad)

    def pull_in():
        row = pg.locator("tr", has_text="Re-run QIIME2 denoising")
        row.get_by_role("button", name="Add to this week").click()
        expect(pg.locator("table").first.get_by_text("Re-run QIIME2 denoising")).to_be_visible(timeout=10000)
        it = next(i for i in state()["items"].values() if i["issue"] and state()["issues"][str(i["issue"])]["title"] == "Re-run QIIME2 denoising")
        assert it["values"].get("Sprint") == "w1", it["values"]  # w1 = this week in mock.mjs
    check("Sprint: backlog task pulled into this week", pull_in)

    def sprint_suggest():
        panel = pg.get_by_role("region", name="Suggested for this week")
        expect(panel).to_be_visible(timeout=10000)
        row = panel.locator("li", has_text="Order TURBO DNase")
        expect(row).to_contain_text("overdue")
        expect(row).to_contain_text("left over from")
        n = panel.locator("li").count()
        panel.get_by_role("button", name=re.compile(rf"Add {n} to this week")).click()
        wait_until(lambda: item_by_title("Order TURBO DNase")[1]["values"].get("Sprint") == "w1", msg="moved into this week")
        expect(pg.locator(".suggest li", has_text="Order TURBO DNase")).to_have_count(0, timeout=10000)  # no longer suggested
        expect(pg.locator("table").first.get_by_text("Order TURBO DNase")).to_be_visible()
    check("Sprint: suggestions from the backlog (overdue first, with reasons) are added in one go", sprint_suggest)

    def sprint_nav():
        pg.get_by_role("link", name="Next").click()
        expect(pg.locator(".week-num")).to_have_text(str(NEXT_WEEK), timeout=10000)
        pg.get_by_role("link", name="This week").first.click()
        expect(pg.locator(".week-num")).to_have_text(str(WEEK), timeout=10000)
        pg.goto(LOCAL + "/sprint?s=garbage")
        expect(pg.locator(".week-num")).to_have_text(str(WEEK))
    check("Sprint: previous/next navigation and bad ?s= falls back", sprint_nav)

    # ---------- prompt box
    def prompt_tonight():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("SWE exam preparation due tonight 1:00AM from now on.")
        ta.press("Enter")
        title = pg.get_by_label("Title", exact=True)
        expect(title).to_have_value("Prepare for SWE exam", timeout=10000)
        due = pg.get_by_label("Due date", exact=True).input_value(); tm = pg.get_by_label("Time", exact=True).input_value()
        assert tm == "01:00", f"time {tm!r}"
        assert due and due >= TODAY.isoformat(), f"due {due!r}"
        pg.get_by_role("button", name="Add 1 task").click()
        expect(pg.locator(".dock-msg.ok")).to_contain_text("Added #", timeout=15000)
        s = state()
        iss = next(i for i in s["issues"].values() if i["title"] == "Prepare for SWE exam")
        assert set(iss["labels"]) == {"area:study", "type:reading", "course:swe"}, iss["labels"]
        assert iss["body"] == '<!-- hq: {"time": "01:00"} -->', iss["body"]
        it = next(i for i in s["items"].values() if i["issue"] == iss["number"])
        assert it["values"]["Status"] == "Todo" and it["values"]["Priority"] == "P0" and it["values"]["Area"] == "Study", it["values"]
        assert it["values"]["Due"] == due and it["values"].get("Sprint"), it["values"]
        assert ta.input_value() == ""
    check("Prompt: 'tonight 1:00AM' fills date+time, files issue like hq add", prompt_tonight)

    def prompt_non_hq():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("buy milk"); ta.press("Enter")
        expect(pg.locator(".draft.skipped")).to_be_visible(timeout=10000)
        expect(pg.get_by_label("Area", exact=True)).to_have_value("none")
        expect(pg.get_by_role("button", name="Add 0 tasks")).to_be_disabled()
        pg.get_by_label("Area", exact=True).select_option("study")
        expect(pg.get_by_role("button", name="Add 1 task")).to_be_enabled()
        ta.press("Escape")
        expect(pg.locator(".drafts-panel")).to_have_count(0)
    check("Prompt: a task outside every area is skipped unless you pick one; Escape closes drafts", prompt_non_hq)

    def prompt_shift_enter_and_grow():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("")
        h1 = ta.evaluate("e => e.offsetHeight")
        ta.type("line one"); ta.press("Shift+Enter"); ta.type("line two"); ta.press("Shift+Enter"); ta.type("line three")
        assert ta.input_value().count("\n") == 2, "Shift+Enter didn't add newlines"
        h2 = ta.evaluate("e => e.offsetHeight")
        assert h2 > h1, f"box didn't grow ({h1} → {h2})"
        ta.fill("")
    check("Prompt: Shift+Enter adds lines and the box grows", prompt_shift_enter_and_grow)

    def prompt_ime():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("내일 실험")
        # Enter during Korean composition must not send
        ta.evaluate("""e => e.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, isComposing: true}))""")
        time.sleep(0.6)
        assert pg.locator(".drafts-panel").count() == 0, "sent while composing"
        assert ta.input_value() == "내일 실험"
        ta.fill("")
    check("Prompt: Enter while composing Korean doesn't send", prompt_ime)

    def prompt_rate_limit():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("ratelimit please"); ta.press("Enter")
        expect(pg.locator(".dock-msg.error")).to_contain_text("rate limit", timeout=10000)
        ta.fill("")
    check("Prompt: Gemini 429 shows a clear message", prompt_rate_limit)

    def prompt_partial_failure():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("FAILFIELD please"); ta.press("Enter")
        pg.get_by_role("button", name="Add 1 task").click(timeout=10000)
        expect(pg.locator(".dock-msg.error")).to_contain_text("was created, but its board fields", timeout=10000)
        pg.get_by_role("button", name="Cancel").click()
    check("Prompt: half-finished issue reports its number", prompt_partial_failure)

    def prompt_bad_edit():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("qPCR friday 2pm"); ta.press("Enter")
        expect(pg.get_by_label("Time", exact=True)).to_have_value("14:00", timeout=10000)  # "2:00 PM" normalised
        pg.get_by_label("Title", exact=True).fill("")
        pg.get_by_role("button", name="Add 1 task").click()
        expect(pg.locator(".dock-msg.error")).to_contain_text("needs a title", timeout=10000)
        pg.get_by_role("button", name="Cancel").click()
    check("Prompt: '2:00 PM' normalised; empty title refused by the server", prompt_bad_edit)

    def slash_and_tokens():
        pg.goto(LOCAL + "/")
        pg.locator("h1").click()
        pg.keyboard.press("/")
        ta = pg.get_by_label("Describe tasks to add")
        expect(ta).to_be_focused()
        ta.fill("qPCR friday 2pm p0"); ta.press("Enter")
        expect(pg.get_by_label("Priority", exact=True)).to_have_value("P0", timeout=10000)
        pg.get_by_role("button", name="Cancel").click()
        ta.fill("")
    check("Prompt: '/' focuses the prompt; 'p0' overrides Gemini's priority", slash_and_tokens)

    def prompt_estimate():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("qPCR friday 2pm 1.5h"); ta.press("Enter")
        est = pg.get_by_label("Estimate hours")
        expect(est).to_have_value("1.5", timeout=10000)  # Gemini (the fake one) gave none: read from the note
        pg.get_by_label("Title", exact=True).fill("qPCR plate estimate test")
        pg.get_by_role("button", name="Add 1 task").click()
        expect(pg.locator(".dock-msg.ok")).to_contain_text("Added", timeout=15000)
        it = item_by_title("qPCR plate estimate test")[1]
        assert it["values"].get("Estimate") == 1.5, it["values"]
        pg.goto(LOCAL + "/sprint")
        expect(pg.get_by_label("Estimate in hours for qPCR plate estimate test")).to_have_value("1.5", timeout=10000)
        pg.goto(LOCAL + "/")
        expect(pg.locator("article", has_text="qPCR plate estimate test")).to_contain_text("1.5h")
    check("Prompt: an estimate in the note ('1.5h') is saved and shows on Board and Sprint", prompt_estimate)

    def prompt_estimates_per_line():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("Reading Research_Gap_Novelty_Manual_KR.docx by PI, study, 2h\nResearch_Gap_50_Prompts_KR.docx by PI, study, 1.5h\nChatGPT_Research_Gap_wholeprocess.docx by PI, study, 30 min")
        ta.press("Enter")
        ests = pg.get_by_label("Estimate hours")
        expect(ests).to_have_count(3, timeout=10000)
        assert [ests.nth(i).input_value() for i in range(3)] == ["2", "1.5", "0.5"], [ests.nth(i).input_value() for i in range(3)]
        pg.get_by_role("button", name="Cancel").click()
        ta.fill("")
    check("Prompt: several tasks, one per line: each gets its own line's estimate", prompt_estimates_per_line)

    def prompt_command_change():
        n = item_by_title("Re-run QIIME2 denoising")[0]["number"]
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill(f"#{n} in review"); ta.press("Enter")
        ch = pg.locator(".change", has_text="Re-run QIIME2 denoising")
        expect(ch).to_contain_text("Todo → In review", timeout=10000)
        pg.get_by_role("button", name="Change 1").click()
        expect(pg.locator(".dock-msg.ok")).to_contain_text(f"Changed #{n}", timeout=10000)
        assert item_by_title("Re-run QIIME2 denoising")[1]["values"]["Status"] == "In review"
        ta.fill(f"#{n} todo"); ta.press("Enter")
        expect(pg.locator(".change")).to_contain_text("In review → Todo", timeout=10000)
        pg.get_by_role("button", name="Change 1").click()
        expect(pg.locator(".dock-msg.ok")).to_contain_text(f"Changed #{n}", timeout=10000)
        assert item_by_title("Re-run QIIME2 denoising")[1]["values"]["Status"] == "Todo"
        ta.fill("#999999 done"); ta.press("Enter")
        expect(pg.get_by_text("No task or change found")).to_be_visible(timeout=10000)
        ta.press("Escape")
    check("Prompt: '#22 in review' changes a task without AI; unknown numbers are ignored", prompt_command_change)

    def prompt_ai_change():
        ta = pg.get_by_label("Describe tasks to add")
        ta.fill("TURBO arrived, so that's done. Next I need to plate the transformants"); ta.press("Enter")
        expect(pg.locator(".change", has_text="Order TURBO DNase")).to_contain_text("→ Done", timeout=10000)
        expect(pg.locator(".change")).to_have_count(1)  # the made-up #99999 is dropped
        expect(pg.get_by_label("Title", exact=True)).to_have_value("Plate the transformants")
        pg.get_by_role("button", name="Add 1 task, change 1").click()
        expect(pg.locator(".dock-msg.ok")).to_contain_text("Changed", timeout=15000)
        expect(pg.locator(".dock-msg.ok")).to_contain_text("Added")
        iss, it = item_by_title("Order TURBO DNase")
        assert iss["state"] == "CLOSED" and it["values"]["Status"] == "Done", (iss["state"], it["values"])
        assert item_by_title("Plate the transformants")[0]["labels"] == ["area:wet"]
    check("Prompt: one message adds a task and finishes another (Gemini sees the board)", prompt_ai_change)

    def today_suggest():
        pg.get_by_role("navigation", name="Views").get_by_role("link", name="Today", exact=True).click()
        pg.wait_for_url("**/today")
        seoul_h = datetime.now(timezone.utc).astimezone(__import__("zoneinfo").ZoneInfo("Asia/Seoul")).hour
        panel = pg.get_by_role("group", name="Suggested times")
        if seoul_h >= 21:
            return  # little of the day left: suggestions may rightly be empty
        expect(panel).to_be_visible(timeout=10000)
        first = panel.locator("li").first
        title = first.locator(".st-title").inner_text()
        when = first.locator(".st-time").inner_text().split("–")[0]
        first.get_by_role("button", name=re.compile("^Place ")).click()
        block = pg.locator(".block.task", has_text=title)
        expect(block).to_contain_text(when, timeout=10000)
        wait_until(lambda: f'"time": "{when}"' in item_by_title(title)[0]["body"], msg="suggested time saved")
        block.get_by_role("button", name=re.compile("^Remove ")).click()
        wait_until(lambda: f'"time": "{when}"' not in item_by_title(title)[0]["body"], msg="removed again")
    check("Today: suggested times fit free gaps; Place puts the task there", today_suggest)

    def worked_lane():
        pg.goto(LOCAL + "/today")
        bars = pg.locator(".worked-bar")
        expect(bars.first).to_be_attached(timeout=10000)  # the timer sessions stopped earlier today
        label = bars.first.get_attribute("aria-label")
        assert label.startswith("Worked ") and ":" in label, label
        expect(pg.locator(".tl-legend")).to_contain_text("actually worked")
        pg.goto(LOCAL + "/calendar")
        expect(pg.locator(".day.today .day-worked")).to_contain_text("h")
        s = state()
        bodies = [i["body"] for i in s["issues"].values() if '"work"' in i["body"]]
        assert bodies, "no timer session saved"
    check("Worked time: timer sessions show as a lane on Today and as hours per day in Calendar", worked_lane)

    def today_planner():
        pg.get_by_role("navigation", name="Views").get_by_role("link", name="Today", exact=True).click()
        pg.wait_for_url("**/today")
        queue = pg.get_by_role("region", name="To plan today")
        expect(queue.get_by_role("link", name="Algorithm HW 5")).to_be_visible()
        expect(pg.locator(".apple-chip", has_text="Mom's birthday")).to_be_visible()
        expect(pg.locator(".block.apple", has_text="Lunch with Minji")).to_contain_text("12:00")
        before = state()["dispatches"]
        at = pg.get_by_label("Time for Algorithm HW 5")
        at.fill("10:00"); at.press("Enter")
        block = pg.locator(".block.task", has_text="Algorithm HW 5")
        expect(block).to_contain_text("10:00–", timeout=10000)
        # the time is saved first, then the due date (on days when the task wasn't already due today)
        wait_until(lambda: '"time": "10:00"' in item_by_title("Algorithm HW 5")[0]["body"]
                   and item_by_title("Algorithm HW 5")[1]["values"].get("Due") == TODAY.isoformat(), msg="time and due date saved")
        s = state()
        iss = [i for i in s["issues"].values() if i["title"] == "Algorithm HW 5"][0]
        it = [i for i in s["items"].values() if i["issue"] == iss["number"]][0]
        assert '"time": "10:00"' in iss["body"] and it["values"]["Due"] == TODAY.isoformat(), (iss["body"], it["values"])
        wait_until(lambda: state()["dispatches"] > before, msg="calendar refreshed")
        expect(block).to_contain_text("10:00–13:00")  # its 3 h estimate is the block's length
        assert "duration_min" not in iss["body"] or '"duration_min": null' in iss["body"], iss["body"]
        n = state()["dispatches"]
        block.get_by_label("Length of Algorithm HW 5").select_option("90")
        expect(block).to_contain_text("10:00–11:30", timeout=10000)
        wait_until(lambda: item_by_title("Algorithm HW 5")[1]["values"].get("Estimate") == 1.5, msg="length → Estimate")
        wait_until(lambda: state()["dispatches"] > n, msg="calendar refreshed after a length change")
        # …and the other way round: the estimate set in Sprint is the block's length in Today
        pg.get_by_role("navigation", name="Views").get_by_role("link", name="Sprint", exact=True).click()
        pg.wait_for_url("**/sprint")
        est = pg.get_by_label("Estimate in hours for Algorithm HW 5")
        expect(est).to_have_value("1.5", timeout=10000)
        n = state()["dispatches"]
        est.fill("2"); est.press("Enter")
        wait_until(lambda: item_by_title("Algorithm HW 5")[1]["values"].get("Estimate") == 2, msg="estimate saved")
        wait_until(lambda: state()["dispatches"] > n, msg="calendar refreshed after an estimate change")
        pg.get_by_role("navigation", name="Views").get_by_role("link", name="Today", exact=True).click()
        pg.wait_for_url("**/today")
        block = pg.locator(".block.task", has_text="Algorithm HW 5")
        expect(block).to_contain_text("10:00–12:00", timeout=10000)
        # drag a second task onto the timeline (HTML5 drag and drop)
        canvas = pg.locator(".tl-canvas")
        canvas.scroll_into_view_if_needed()
        pg.locator(".qcard", has_text="Re-run QIIME2 denoising").drag_to(canvas, source_position={"x": 20, "y": 4}, target_position={"x": 300, "y": 14 * 60 - 7 * 60})
        qb = pg.locator(".block.task", has_text="Re-run QIIME2 denoising")
        expect(qb).to_contain_text("14:00–15:00", timeout=10000)
        # move it by its middle: the block's top follows the pointer's grab point (lands 2 h later, not 1.5 h)
        wait_until(lambda: '"time": "14:00"' in item_by_title("Re-run QIIME2 denoising")[0]["body"], msg="placed")
        qb.drag_to(canvas, source_position={"x": 200, "y": 30}, target_position={"x": 300, "y": 16 * 60 - 7 * 60 + 30})
        expect(qb).to_contain_text("16:00–17:00", timeout=10000)
        block.get_by_role("button", name=re.compile("Remove Algorithm HW 5")).click()
        expect(queue.get_by_role("link", name="Algorithm HW 5")).to_be_visible(timeout=10000)
        wait_until(lambda: '"time"' not in item_by_title("Algorithm HW 5")[0]["body"], msg="time cleared on GitHub")
    check("Today: schedule by time box and by drag, change length, remove; Apple events shown", today_planner)

    # ---------- calendar & roadmap
    def calendar():
        pg.get_by_role("navigation", name="Views").get_by_role("link", name="Calendar", exact=True).click()
        pg.wait_for_url("**/calendar")
        expect(pg.get_by_role("heading", name=month_label(TODAY))).to_be_visible()
        pg.goto(LOCAL + f"/calendar?m={QPCR_DAY:%Y-%m}")
        expect(pg.locator(".ev", has_text="qPCR: UPF2 on F1 cDNA")).to_contain_text("14:00")
        pg.get_by_role("link", name="Next month").click()
        expect(pg.get_by_role("heading", name=month_label(NEXT_MONTH))).to_be_visible(timeout=10000)
        pg.goto(LOCAL + "/calendar?m=2026-13")
        expect(pg.get_by_role("heading", name=month_label(TODAY))).to_be_visible()
        pg.goto(LOCAL + f"/calendar?m={QPCR_DAY:%Y-%m}&area=wet")
        assert pg.locator(".ev.a-study").count() == 0 and pg.locator(".ev.a-wet").count() > 0
        pg.goto(LOCAL + "/calendar")
        expect(pg.locator(".ev.apple", has_text="Lunch with Minji")).to_be_visible()
    check("Calendar: events, time, month nav, bad ?m=, area filter", calendar)

    def calendar_sunday_and_apple_toggle():
        pg.goto(LOCAL + "/calendar")
        heads = pg.locator(".dow").all_inner_texts()
        assert heads == ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], heads
        idx = pg.evaluate("() => [...document.querySelectorAll('.day')].findIndex(d => d.classList.contains('today'))")
        assert idx % 7 == (TODAY.weekday() + 1) % 7, f"today in column {idx % 7}"  # Python: Mon=0; grid: Sun=0
        box = pg.locator(".day.today").bounding_box(); col = pg.locator(".dow").nth((TODAY.weekday() + 1) % 7).bounding_box()
        assert abs(box["x"] - col["x"]) < 3, "today not under its weekday"
        toggle = pg.get_by_label("My calendars")
        expect(toggle).to_be_checked()
        expect(pg.locator(".ev.apple", has_text="Lunch with Minji")).to_be_visible()
        toggle.uncheck()
        expect(pg.locator(".ev.apple")).to_have_count(0, timeout=10000)
        pg.reload()
        expect(pg.get_by_label("My calendars")).not_to_be_checked()
        expect(pg.locator(".ev.apple")).to_have_count(0)
        pg.goto(LOCAL + "/today")
        expect(pg.get_by_label("My calendars")).not_to_be_checked()
        expect(pg.locator(".block.apple")).to_have_count(0)
        pg.get_by_label("My calendars").check()
        expect(pg.locator(".block.apple", has_text="Lunch with Minji")).to_be_visible(timeout=10000)
    check("Calendar: Sunday first, today under its weekday; Apple Calendar checkbox hides/shows, remembered", calendar_sunday_and_apple_toggle)

    def roadmap():
        pg.goto(LOCAL + "/roadmap")
        expect(pg.get_by_role("heading", name="Roadmap")).to_be_visible()
        assert pg.locator(".rm-bar").count() >= 5
        bar = pg.locator(".rm-bar[title^='RNA extraction F2 lines']")
        assert bar.evaluate("e => e.getBoundingClientRect().width") > 15, "Start→Due bar too short"
    check("Roadmap: bars from Start to Due", roadmap)

    # ---------- loading state
    def nav_progress():
        pg.goto(LOCAL + "/")
        pg.evaluate("""() => { window.__seen = []; const el = document.querySelector('.navbar-progress');
          new MutationObserver(() => window.__seen.push(el.className)).observe(el, {attributes: true}); }""")
        pg.get_by_role("navigation", name="Views").get_by_role("link", name="Roadmap", exact=True).click()
        pg.wait_for_url("**/roadmap"); time.sleep(0.6)
        seen = pg.evaluate("window.__seen")
        assert any("loading" in c for c in seen) and any("done" in c for c in seen), seen
    check("Navigation: progress bar starts on click", nav_progress)

    # ---------- keyboard / a11y basics
    def keyboard():
        pg.goto(LOCAL + "/")
        pg.keyboard.press("Tab")
        expect(pg.get_by_role("link", name="Skip to content")).to_be_focused()
        imgs_without_label = pg.evaluate("""() => [...document.querySelectorAll('select,input,textarea')].filter(e => !e.labels?.length && !e.getAttribute('aria-label')).length""")
        assert imgs_without_label == 0, f"{imgs_without_label} unlabeled controls"
    check("A11y: skip link first, every control labeled", keyboard)

    def mobile():
        m = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True)
        mp = m.new_page()
        mp.goto(LOCAL + "/sprint")
        expect(mp.locator(".week-num")).to_be_visible()
        overflow = mp.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 1")
        assert not overflow, "horizontal scroll on mobile"
        mp.screenshot(path=f"{OUT}/mobile-sprint.png", full_page=True)
        m.close()
    check("Mobile: no horizontal overflow on Sprint", mobile)

    # ---------- cloud mode: sessions
    def cloud_no_session():
        c = b.new_context(); cp = c.new_page()
        cp.goto(CLOUD + "/sprint")
        cp.wait_for_url("**/login**", timeout=10000)
        expect(cp.get_by_role("link", name="Sign in with GitHub")).to_be_visible()
        c.close()
    check("Cloud: no session → sign-in page", cloud_no_session)

    def cloud_valid():
        c = b.new_context(); c.add_cookies([{"name": "hq_session", "value": seal({"login": "ada", "token": "test-token"}, "testsecret1234567890"), "url": CLOUD}])
        cp = c.new_page(); cp.goto(CLOUD + "/")
        expect(cp.get_by_text("qPCR: UPF2 on F1 cDNA")).to_be_visible(timeout=10000)
        expect(cp.get_by_role("button", name="Sign out")).to_be_visible()
        c.close()
    check("Cloud: valid session shows the board", cloud_valid)

    def cloud_wrong_user():
        c = b.new_context(); c.add_cookies([{"name": "hq_session", "value": seal({"login": "someone-else", "token": "test-token"}, "testsecret1234567890"), "url": CLOUD}])
        cp = c.new_page(); cp.goto(CLOUD + "/")
        cp.wait_for_url("**/login**", timeout=10000)
        c.close()
    check("Cloud: session for another GitHub user is rejected", cloud_wrong_user)

    def cloud_forged():
        c = b.new_context(); c.add_cookies([{"name": "hq_session", "value": seal({"login": "ada", "token": "test-token"}, "a-different-secret!!"), "url": CLOUD}])
        cp = c.new_page(); cp.goto(CLOUD + "/")
        cp.wait_for_url("**/login**", timeout=10000)
        c.close()
    check("Cloud: cookie sealed with another secret is rejected", cloud_forged)

    def cloud_expired_token():
        c = b.new_context(); c.add_cookies([{"name": "hq_session", "value": seal({"login": "ada", "token": "revoked"}, "testsecret1234567890"), "url": CLOUD}])
        cp = c.new_page(); cp.goto(CLOUD + "/")
        cp.wait_for_url("**/login?error=**", timeout=10000)
        expect(cp.locator("p.error")).to_contain_text("Sign in again")
        assert not any(ck["name"] == "hq_session" for ck in c.cookies()), "stale cookie kept"
        c.close()
    check("Cloud: revoked GitHub token → signed out with a message", cloud_expired_token)

    # ---------- settings, feeds (local mode: ada, an existing hq CLI board)
    def settings_page():
        pg.goto(LOCAL + "/settings")
        expect(pg.get_by_role("heading", name="Settings")).to_be_visible()
        expect(pg.get_by_role("link", name="ada/hq")).to_be_visible()
        expect(pg.get_by_label("Time zone")).to_have_value("Asia/Seoul")
        expect(pg.get_by_label("In-progress limit")).to_have_value("3")
        pg.get_by_label("Weeks in the calendar start on").select_option("1")
        pg.get_by_role("button", name="Save").click()
        expect(pg.get_by_role("status")).to_have_text("Saved", timeout=10000)
        cfg = json.loads(next(r for k, r in state()["repos"].items() if k == "ada/hq")["files"]["hq.config.json"]["text"])
        assert cfg["week_start"] == 1 and cfg["calendar"]["gist_id"] == "g123" and cfg["project_number"] == 3, cfg
        pg.goto(LOCAL + "/calendar")
        assert pg.locator(".dow").all_inner_texts()[0] == "Mon"
        pg.goto(LOCAL + "/settings")
        pg.get_by_label("Weeks in the calendar start on").select_option("0")
        pg.get_by_role("button", name="Save").click()
        expect(pg.get_by_role("status")).to_have_text("Saved", timeout=10000)
    check("Settings: week start saved to hq.config.json (other keys kept) and used by Calendar", settings_page)

    def settings_bad_input():
        pg.goto(LOCAL + "/settings")
        links = pg.get_by_label("Your calendars (one link per line)")
        links.fill("https://evil.example.com/cal.ics"); pg.get_by_role("button", name="Save").click()
        expect(pg.locator("p.error")).to_contain_text("can only read", timeout=10000)
        links.fill(""); pg.get_by_label("Time zone").fill("Mars/Olympus"); pg.get_by_role("button", name="Save").click()
        expect(pg.locator("p.error")).to_contain_text("time zone", timeout=10000)
        pg.get_by_label("Time zone").fill("Asia/Seoul"); pg.get_by_label("In-progress limit").fill("0"); pg.get_by_role("button", name="Save").click()
        expect(pg.locator("p.error")).to_contain_text("whole number", timeout=10000)
        pg.get_by_label("In-progress limit").fill("3")
    check("Settings: other hosts, bad time zone and bad limit are refused", settings_bad_input)

    def calendar_redirect_blocked():
        pg.goto(LOCAL + "/settings")
        pg.get_by_label("Your calendars (one link per line)").fill("http://127.0.0.1:4010/redirect.ics")
        pg.get_by_role("button", name="Save").click()
        expect(pg.get_by_role("status")).to_have_text("Saved", timeout=10000)
        pg.goto(LOCAL + "/calendar")
        expect(pg.locator(".notice")).to_contain_text("redirected somewhere HQ won't follow")
        expect(pg.locator(".ev.apple", has_text="Lunch with Minji")).to_be_visible()  # the other calendar still shows
        pg.goto(LOCAL + "/settings")
        pg.get_by_label("Your calendars (one link per line)").fill("")
        pg.get_by_role("button", name="Save").click()
        expect(pg.get_by_role("status")).to_have_text("Saved", timeout=10000)
    check("Calendars: a link that redirects to another host isn't followed", calendar_redirect_blocked)

    def feeds():
        pg.goto(LOCAL + "/settings")
        boxes = pg.locator(".feed-list input")
        expect(boxes).to_have_count(3)
        url = pg.get_by_label("Wet lab feed").input_value()
        assert url.endswith(f"/feed/{FEED_KEY}/hq-wet.ics"), url
        r = urllib.request.urlopen(url)
        body = r.read().decode()
        assert r.headers["Content-Type"].startswith("text/calendar"), r.headers["Content-Type"]
        assert "X-WR-CALNAME:HQ · Wet lab" in body and "qPCR: UPF2 on F1 cDNA" in body and "Algorithm HW 5" not in body, body[:400]
        for bad in [f"/feed/wrong-key-0123456789/hq-wet.ics", f"/feed/{FEED_KEY}/hq-nope.ics", f"/feed/{FEED_KEY}/..%2Fsecret.ics"]:
            try:
                urllib.request.urlopen(LOCAL + bad); raise AssertionError(f"{bad} answered")
            except urllib.error.HTTPError as e:
                assert e.code == 404, (bad, e.code)
    check("Feeds: one .ics per area with the right tasks; wrong key or file → 404", feeds)

    def repair_noop():
        pg.goto(LOCAL + "/settings")
        pg.get_by_role("button", name="Repair board").click()
        expect(pg.locator(".setup-log")).to_be_visible(timeout=20000)
        txt = pg.locator(".setup-log").inner_text()
        assert "Added the Spent field" not in txt, txt  # Spent was created by the timer test already
        assert "lacks Other" not in txt
    check("Settings: Repair board on a complete board adds nothing", repair_noop)

    # ---------- first run (cloud mode: bea has no repo yet)
    def first_run():
        c = b.new_context(viewport={"width": 1280, "height": 900}, timezone_id="Europe/Berlin")
        c.add_cookies([{"name": "hq_session", "value": seal({"login": "bea", "token": "fresh-token"}, "testsecret1234567890"), "url": CLOUD}])
        cp = c.new_page()
        cp.goto(CLOUD + "/")
        cp.wait_for_url("**/setup", timeout=10000)
        expect(cp.get_by_role("heading", name="Welcome to HQ")).to_be_visible()
        expect(cp.get_by_label("Time zone")).to_have_value("Europe/Berlin")
        expect(cp.get_by_label("Area 1 name")).to_have_value("Work")
        cp.get_by_label("Area 4 name").fill("Side project")
        cp.get_by_label("Area 4 colour").select_option("RED")
        cp.screenshot(path=f"{OUT}/setup.png", full_page=True)
        cp.get_by_role("button", name="Create my board").click()
        expect(cp.get_by_role("heading", name="Your board is ready")).to_be_visible(timeout=30000)
        cp.screenshot(path=f"{OUT}/setup-done.png", full_page=True)
        st = state()
        repo = st["repos"]["bea/hq"]
        assert repo["private"], "repo not private"
        cfg = json.loads(repo["files"]["hq.config.json"]["text"])
        assert list(cfg["areas"]) == ["work", "study", "life", "side-project"], cfg["areas"]
        assert cfg["areas"]["side-project"]["color"] == "RED" and cfg["timezone"] == "Europe/Berlin" and cfg["project_number"], cfg
        proj = st["projects"]["bea"][0]
        f = proj["fields"]
        assert [o["name"] for o in f["Status"]["options"]] == ["Todo", "In progress", "In review", "Done"], f["Status"]
        assert [o["name"] for o in f["Area"]["options"]] == ["Work", "Study", "Life", "Side project"]
        for name in ["Priority", "Start", "Due", "Estimate", "Spent", "Sprint"]:
            assert name in f, f"{name} missing"
        assert len(f["Sprint"]["configuration"]["iterations"]) == 52
        assert {"area:work", "area:side-project"} <= {l["name"] for l in repo["labels"]}
        cp.get_by_role("link", name="Open HQ").click()
        cp.wait_for_url("**/today", timeout=10000)
        cp.goto(CLOUD + "/")
        nav = cp.get_by_role("navigation", name="Filter by area")
        for name in ["Work", "Study", "Life", "Side project"]:
            expect(nav.get_by_role("link", name=name)).to_be_visible()
        # no Gemini on this server: one task per message, shortcuts and plain times still work
        ta = cp.get_by_label("Describe tasks to add")
        ta.fill("Write the report tomorrow 3pm 2h #side-project p1"); ta.press("Enter")
        expect(cp.get_by_label("Title", exact=True)).to_have_value("Write the report", timeout=10000)
        expect(cp.get_by_label("Area", exact=True)).to_have_value("side-project")
        expect(cp.get_by_label("Time", exact=True)).to_have_value("15:00")
        expect(cp.get_by_label("Priority", exact=True)).to_have_value("P1")
        expect(cp.get_by_label("Estimate hours")).to_have_value("2")
        due = cp.get_by_label("Due date", exact=True).input_value()
        berlin = datetime.now(timezone.utc).astimezone(__import__("zoneinfo").ZoneInfo("Europe/Berlin")).date()
        assert due == (berlin + timedelta(days=1)).isoformat(), due
        cp.get_by_role("button", name="Add 1 task").click()
        expect(cp.locator(".dock-msg.ok")).to_contain_text("Added #", timeout=15000)
        st = state()
        iss = next(i for i in st["issues"].values() if i["title"] == "Write the report")
        assert iss["repo"] == "bea/hq" and iss["labels"] == ["area:side-project"], iss
        it = next(i for i in st["items"].values() if i["issue"] == iss["number"])
        assert it["values"]["Area"] == "Side project" and it["values"]["Status"] == "Todo" and it["values"].get("Sprint"), it["values"]
        assert it["values"].get("Estimate") == 2, it["values"]
        cp.goto(CLOUD + "/")
        card = cp.locator("article", has_text="Write the report")
        expect(card.locator(".tape.a-side-project")).to_have_text("Side project")
        color = card.locator(".tape").evaluate("e => getComputedStyle(e).borderLeftColor")
        assert color not in ("rgb(116, 129, 124)", ""), color  # not the grey default
        cp.screenshot(path=f"{OUT}/first-board.png", full_page=True)
        cp.goto(CLOUD + "/settings")
        expect(cp.get_by_text("Right now they belong to")).to_contain_text("ada")
        c.close()
    check("First run: setup creates a private repo, settings, project, fields, sprints, labels; adding works without Gemini", first_run)

    def first_run_again():
        c = b.new_context()
        c.add_cookies([{"name": "hq_session", "value": seal({"login": "bea", "token": "fresh-token"}, "testsecret1234567890"), "url": CLOUD}])
        cp = c.new_page()
        cp.goto(CLOUD + "/setup")
        cp.wait_for_url("**/today", timeout=10000)
        n = len(state()["projects"]["bea"])
        cp.goto(CLOUD + "/settings")
        cp.get_by_role("button", name="Repair board").click()
        expect(cp.locator(".setup-log")).to_contain_text("Everything was already in place", timeout=20000)
        assert len(state()["projects"]["bea"]) == n, "repair made a second project"
        c.close()
    check("First run: /setup after setup goes to Today; repair is a no-op", first_run_again)

    # ---------- demo mode (public preview, no sign-in, nothing saved)
    def demo():
        c = b.new_context(); cp = c.new_page()
        cp.goto(DEMO + "/")
        expect(cp.get_by_text("Draft the Q1 project proposal")).to_be_visible(timeout=10000)
        expect(cp.locator(".demo-pill")).to_have_text("Demo")
        assert cp.get_by_role("link", name="Settings").count() == 0
        ta = cp.get_by_label("Describe tasks to add")
        ta.fill("try something tomorrow"); ta.press("Enter")
        cp.get_by_role("button", name="Add 1 task").click(timeout=10000)
        expect(cp.locator(".dock-msg.error")).to_contain_text("demo", timeout=10000)
        for path in ["/today", "/sprint", "/calendar", "/roadmap"]:
            r = cp.goto(DEMO + path); assert r.status == 200, (path, r.status)
        cp.screenshot(path=f"{OUT}/demo-roadmap.png", full_page=True)
        c.close()
    check("Demo: sample board without sign-in; changes are refused", demo)

    def no_console_errors():
        real = [e for e in errors if "favicon" not in e and "Failed to load resource" not in e]
        assert not real, real[:3]
    check("No uncaught errors in the browser console", no_console_errors)

    # screenshots for the design review
    for name, url in [("board", "/"), ("sprint", "/sprint"), ("calendar", "/calendar"), ("roadmap", "/roadmap")]:
        for scheme in ["light", "dark"]:
            sc = b.new_context(viewport={"width": 1360, "height": 900}, color_scheme=scheme)
            sp = sc.new_page(); sp.goto(LOCAL + url); sp.wait_for_load_state("networkidle")
            sp.screenshot(path=f"{OUT}/{name}-{scheme}.png", full_page=True); sc.close()
    lc = b.new_context(viewport={"width": 1200, "height": 800}); lp = lc.new_page(); lp.goto(CLOUD + "/login"); lp.screenshot(path=f"{OUT}/login.png"); lc.close()
    b.close()

for r, n, why in results:
    print(f"{r}  {n}" + (f"\n      → {why}" if why else ""))
passed = sum(r == "PASS" for r, _, _ in results)
print(f"\n{passed}/{len(results)} passed")
sys.exit(0 if passed == len(results) else 1)
