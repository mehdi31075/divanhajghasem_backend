import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import { JSDOM } from "jsdom";
const php = process.env.DIVAN_TEST_PHP || "php";
const html = execFileSync(php, ["tests/render_panel.php"], {
    encoding: "utf8",
});
const sources = await Promise.all(
    ["app", "client"].map((name) =>
        fs.readFile(`public/assets/panel/${name}.js`, "utf8"),
    ),
);
const token = "a".repeat(64);
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
async function waitFor(fn) {
    for (let i = 0; i < 100; i++) {
        if (fn()) return;
        await tick();
    }
    throw new Error("Timed out waiting for form state");
}
async function fixture({ rich = false } = {}) {
    const dom = new JSDOM(html, {
        url: "https://fixture.test/index.php",
        runScripts: "outside-only",
    });
    dom.window.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new dom.window.Event("close"));
    };
    const state = {
        categories: [
            {
                cid: "61",
                category_name: "دسته اول",
                category_image: "one.png",
                author: "نویسنده",
                status: "1",
            },
        ],
        pages: [
            {
                slug: "first-talk",
                title: "سخن اول",
                html_body: "<p>متن اولیه</p>",
                revision: 1,
            },
        ],
        posts: [],
        videos: [],
        media: [],
        users: [
            {
                id: "1",
                name: "کاربر آزمایشی",
                mobile: "09123456789",
                created_at: "2026-10-09T10:00:00Z",
                support_messages: "2",
            },
        ],
        supportMessages: [
            {
                id: "1",
                user_name: "کاربر آزمایشی",
                user_mobile: "09123456789",
                message: "پیشنهاد فارسی",
                reply: null,
                created_at: "2026-10-09T10:00:00Z",
                replied_at: null,
            },
        ],
        mutations: 0,
        expired: false,
        loseNextResponse: false,
    };
    dom.window.confirm = () => true;
    dom.window.alert = () => {};
    dom.window.scrollTo = () => {};
    dom.window.fetch = async (url, init) => {
        assert.equal(init.credentials, "omit");
        const action = url.searchParams.get("action") || "";
        const fields = init.body ? Object.fromEntries(init.body.entries()) : {};
        const reply = (data, status = 200) =>
            new Response(JSON.stringify(data), { status });
        if (action === "login") {
            state.expired = false;
            return fields.username === "wrong"
                ? reply({ ok: false }, 401)
                : reply({
                      ok: true,
                      access_token: token,
                      token_type: "Bearer",
                  });
        }
        if (!action) {
            const cat = url.searchParams.get("cat_id"),
                id = url.searchParams.get("nid");
            const rows =
                cat || id
                    ? state.posts.filter((p) =>
                          cat ? String(p.cat_id) === cat : String(p.nid) === id,
                      )
                    : state.categories;
            return reply(rows.length ? { AndroidEbookApp: rows } : []);
        }
        assert.equal(init.headers.Authorization, `Bearer ${token}`);
        if (state.expired) return reply({ ok: false }, 401);
        if (action === "me")
            return reply({ ok: true, username: "fixture-admin" });
        if (action === "logout") return reply({ ok: true });
        if (action === "stats")
            return reply({
                ok: true,
                stats: {
                    posts: state.posts.length,
                    categories: state.categories.length,
                },
            });
        if (action === "posts")
            return reply({
                ok: true,
                posts: [...state.posts].reverse(),
                total: state.posts.length,
                page: 1,
            });
        if (action === "pages") return reply({ ok: true, pages: state.pages });
        if (action === "media_list")
            return reply({
                ok: true,
                videos: state.videos,
                media: state.media.length
                    ? state.media
                    : state.videos.map((item) => ({ ...item, type: "video" })),
            });
        if (action === "support_list")
            return reply({ ok: true, messages: state.supportMessages });
        if (action === "users") return reply({ ok: true, users: state.users });
        if (
            action === "page_update" &&
            Number(fields.revision) !==
                state.pages.find((p) => p.slug === fields.slug).revision
        )
            return reply(
                { ok: false, message: "صفحه روی سرور تغییر کرده است" },
                409,
            );
        if (action === "account")
            return reply({
                ok: true,
                account: {
                    Username: "fixture-admin",
                    Email: "fixture@example.test",
                },
            });
        if (action === "app_info" || action === "app_releases") {
            const rel = state.appReleases || [
                {
                    id: "1",
                    version: "۰.۱.۰",
                    version_raw: "0.1.0",
                    filename: "divan-ansaralhossein.apk",
                    download_url: "/download/app.apk",
                    size_bytes: 59000000,
                    size_human: "۵۹ مگابایت",
                    changelog: "نسخه اول",
                    is_latest: true,
                    created_at: "2026-10-10T01:00:00Z",
                },
            ];
            return reply({ ok: true, releases: rel, latest: rel[0] });
        }
        state.mutations++;
        if (action === "category_reorder") {
            state.categories = JSON.parse(fields.ids).map((id) =>
                state.categories.find((c) => c.cid === id),
            );
            if (state.loseNextResponse) {
                state.loseNextResponse = false;
                throw new Error("lost response");
            }
            return reply({ ok: true });
        }
        if (action === "app_upload") {
            state.appUploaded = true;
            const rel = [
                {
                    id: "2",
                    version: "۰.۱.۱",
                    version_raw: "0.1.1",
                    filename: "divan-ansaralhossein-v0.1.1.apk",
                    download_url: "/download/app?id=2",
                    size_bytes: 60000000,
                    size_human: "۶۰ مگابایت",
                    changelog: "نسخه تازه",
                    is_latest: true,
                    created_at: "2026-10-10T02:00:00Z",
                },
            ];
            return reply({ ok: true, releases: rel, latest: rel[0] });
        }
        if (action === "app_scan") {
            state.appScanned = true;
            const rel = state.appReleases || [
                {
                    id: "1",
                    version: "۰.۱.۰",
                    version_raw: "0.1.0",
                    filename: "divan-ansaralhossein.apk",
                    download_url: "/download/app.apk",
                    size_bytes: 59000000,
                    size_human: "۵۹ مگابایت",
                    changelog: "نسخه اول",
                    is_latest: true,
                    created_at: "2026-10-10T01:00:00Z",
                },
            ];
            return reply({
                ok: true,
                message: "فایل‌های هاست بررسی شدند.",
                releases: rel,
                latest: rel[0],
            });
        }
        if (action === "app_set_latest" || action === "app_delete") {
            return reply({ ok: true, releases: [], latest: null });
        }
        if (action === "media_update") {
            state.media.find(
                (item) =>
                    decodeURIComponent(
                        new URL(item.url, "https://fixture.test").pathname
                            .split("/")
                            .pop(),
                    ) === fields.id,
            ).name = fields.name;
            return reply({ ok: true });
        }
        if (action === "support_reply") {
            const m = state.supportMessages.find(
                (item) => item.id === fields.id,
            );
            if (!m.replies) m.replies = [];
            m.replies.push({
                id: String(m.replies.length + 1),
                sender: "admin",
                message: fields.reply,
                created_at: "2026-10-09T11:00:00Z",
            });
            Object.assign(m, {
                reply: fields.reply,
                replied_at: "2026-10-09T11:00:00Z",
            });
            return reply({ ok: true });
        }
        if (action === "support_reply_update") {
            const m = state.supportMessages.find(
                (item) => item.id === fields.ticket_id,
            );
            const r = m?.replies?.find((item) => item.id === fields.id);
            if (r) r.message = fields.message;
            if (m) m.reply = fields.message;
            return reply({ ok: true });
        }
        if (action === "support_reply_delete") {
            const m = state.supportMessages.find(
                (item) => item.id === fields.ticket_id,
            );
            if (m?.replies)
                m.replies = m.replies.filter((item) => item.id !== fields.id);
            if (m)
                m.reply = m?.replies?.length
                    ? m.replies[m.replies.length - 1].message
                    : null;
            return reply({ ok: true });
        }
        if (action === "page_update") {
            const p = state.pages.find((p) => p.slug === fields.slug);
            Object.assign(p, {
                title: fields.title,
                html_body: fields.html_body,
                revision: p.revision + 1,
            });
        } else if (action === "create") {
            state.posts.push({
                ...fields,
                nid: String(state.mutations),
                cat_id: fields.cid,
            });
        } else if (action === "update") {
            const p = state.posts.find((p) => p.nid === fields.id);
            Object.assign(p, fields, { cat_id: fields.cid });
        } else if (action === "delete") {
            state.posts = state.posts.filter((p) => p.nid !== fields.id);
        } else if (action === "category_update") {
            Object.assign(
                state.categories.find((c) => c.cid === fields.id),
                { category_name: fields.category_name, author: fields.author },
            );
        } else throw new Error(`Unhandled action ${action}`);
        if (state.loseNextResponse) {
            state.loseNextResponse = false;
            throw new Error("response lost after commit");
        }
        return reply({ ok: true });
    };
    dom.window.XMLHttpRequest = class MockXHR {
        constructor() {
            this.upload = { onprogress: null };
            this.status = 200;
            this.responseText = "";
            this.onload = null;
            this.onerror = null;
            this.headers = {};
        }
        open(method, url) {
            this.url = new URL(url);
            this.method = method;
        }
        setRequestHeader(name, value) {
            this.headers[name] = value;
        }
        send(formData) {
            setTimeout(async () => {
                try {
                    const res = await dom.window.fetch(this.url, {
                        method: this.method,
                        body: formData,
                        credentials: "omit",
                        headers: this.headers,
                    });
                    this.status = res.status;
                    this.responseText = await res.text();
                    if (this.upload.onprogress)
                        this.upload.onprogress({
                            lengthComputable: true,
                            loaded: 100,
                            total: 100,
                        });
                    if (this.onload) this.onload();
                } catch (err) {
                    if (this.onerror) this.onerror(err);
                }
            }, 0);
        }
    };
    const context = dom.getInternalVMContext();
    if (rich) {
        vm.runInContext(
            await fs.readFile("public/assets/purify/purify.min.js", "utf8"),
            context,
        );
        dom.window.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        };
        dom.window.HTMLCanvasElement.prototype.getContext = () => null;
        dom.window.Range.prototype.getClientRects = () => [];
        dom.window.Range.prototype.getBoundingClientRect = () => ({
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            width: 0,
            height: 0,
        });
        dom.window.HTMLElement.prototype.scrollIntoView = () => {};
        vm.runInContext(
            await fs.readFile(
                "public/assets/ckeditor/ckeditor5.umd.js",
                "utf8",
            ),
            context,
        );
        vm.runInContext(
            await fs.readFile("public/assets/ckeditor/fa.umd.js", "utf8"),
            context,
        );
        const create = dom.window.CKEDITOR.ClassicEditor.create.bind(
            dom.window.CKEDITOR.ClassicEditor,
        );
        dom.window.CKEDITOR.ClassicEditor.create = async (...args) => {
            const editor = await create(...args);
            state.richEditor = editor;
            return editor;
        };
    }
    const client = new vm.SourceTextModule(sources[1], {
        context,
        identifier: "client.js",
    });
    const app = new vm.SourceTextModule(sources[0], {
        context,
        identifier: "app.js",
    });
    await app.link(() => client);
    await app.evaluate();
    const doc = dom.window.document;
    const input = (selector, value) => {
        const node = doc.querySelector(selector);
        assert.ok(node, selector);
        node.value = value;
        node.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    };
    const submit = (selector) =>
        doc
            .querySelector(selector)
            .dispatchEvent(
                new dom.window.Event("submit", {
                    bubbles: true,
                    cancelable: true,
                }),
            );
    const click = (selector) => {
        const node = doc.querySelector(selector);
        assert.ok(node, selector);
        node.click();
    };
    const login = async (username = "fixture-admin") => {
        input("#login-form [name=username]", username);
        input("#login-form [name=password]", "fixture-password");
        submit("#login-form");
        await waitFor(() => !doc.querySelector("#panel").hidden);
    };
    return { dom, state, doc, input, submit, click, login };
}
test("real panel forms login, create, edit and delete using tokens", async () => {
    const f = await fixture();
    try {
        f.input("#login-form [name=username]", "wrong");
        f.input("#login-form [name=password]", "wrong");
        f.submit("#login-form");
        await waitFor(() => f.doc.querySelector("#login-message").textContent);
        assert.equal(f.doc.querySelector("#panel").hidden, true);
        await f.login();
        await waitFor(() => f.doc.querySelector('[data-route="post-new"]'));
        f.click('[data-route="post-new"]');
        await waitFor(() => f.doc.querySelector("#post-form"));
        f.input("[name=news_heading]", "عنوان");
        f.input("[name=news_date]", "زیرعنوان");
        f.input("#body", "<p><strong>متن فارسی</strong></p>");
        f.submit("#post-form");
        await waitFor(() => f.doc.querySelector('[data-route="post/1"]'));
        assert.equal(f.state.posts.length, 1);
        assert.equal(
            f.state.posts[0].news_description,
            "<p><strong>متن فارسی</strong></p>",
        );
        f.click('[data-route="post/1"]');
        await waitFor(() => f.doc.querySelector("#post-form"));
        f.input("[name=news_heading]", "عنوان تازه");
        f.submit("#post-form");
        await waitFor(() => !f.doc.querySelector("#post-form"));
        assert.equal(f.state.posts[0].news_heading, "عنوان تازه");
        assert.equal(
            f.state.posts[0].news_description,
            "<p><strong>متن فارسی</strong></p>",
        );
        f.click('[data-delete="post"]');
        await waitFor(
            () => f.state.posts.length === 0 && f.doc.querySelector(".empty"),
        );
        assert.equal(f.state.mutations, 3);
        f.click("#logout");
        await waitFor(() => !f.doc.querySelector("#login").hidden);
        assert.equal(
            f.dom.window.sessionStorage.getItem("divan_admin_token"),
            null,
        );
    } finally {
        f.dom.window.close();
    }
});
test("category form preserves an existing image and escapes server names", async () => {
    const f = await fixture();
    try {
        await f.login();
        await waitFor(() => f.doc.querySelector('[data-route="categories"]'));
        f.click('[data-route="categories"]');
        await waitFor(() => f.doc.querySelector('[data-route="category/61"]'));
        f.click('[data-route="category/61"]');
        await waitFor(() => f.doc.querySelector("#category-form"));
        const malicious = '<img src=x onerror="window.pwned=1">';
        f.input("[name=category_name]", malicious);
        f.submit("#category-form");
        await waitFor(() => !f.doc.querySelector("#category-form"));
        assert.equal(f.state.categories[0].category_image, "one.png");
        assert.equal(
            f.doc.querySelector(".category-description strong").textContent,
            malicious,
        );
        assert.equal(f.dom.window.pwned, undefined);
    } finally {
        f.dom.window.close();
    }
});
test("expired login retains the unsaved form and resumes it after reauthentication", async () => {
    const f = await fixture();
    try {
        await f.login();
        await waitFor(() => f.doc.querySelector('[data-route="post-new"]'));
        f.click('[data-route="post-new"]');
        await waitFor(() => f.doc.querySelector("#post-form"));
        f.input("[name=news_heading]", "پیش نویس");
        f.input("[name=news_date]", "زیرعنوان");
        f.input("#body", "متن محفوظ");
        f.state.expired = true;
        f.submit("#post-form");
        await waitFor(() => !f.doc.querySelector("#login").hidden);
        assert.equal(f.state.mutations, 0);
        await f.login();
        assert.equal(f.doc.querySelector("#body").value, "متن محفوظ");
        f.submit("#post-form");
        await waitFor(
            () =>
                f.state.posts.length === 1 &&
                !f.doc.querySelector("#post-form"),
        );
        assert.equal(f.state.mutations, 1);
    } finally {
        f.dom.window.close();
    }
});
test("lost create response changes the button to read-only reconciliation", async () => {
    const f = await fixture();
    try {
        await f.login();
        await waitFor(() => f.doc.querySelector('[data-route="post-new"]'));
        f.click('[data-route="post-new"]');
        await waitFor(() => f.doc.querySelector("#post-form"));
        f.input("[name=news_heading]", "پیش نویس");
        f.input("[name=news_date]", "زیرعنوان");
        f.input("#body", "متن محفوظ");
        f.state.loseNextResponse = true;
        f.submit("#post-form");
        await waitFor(
            () =>
                f.doc.querySelector("#post-form button[type=submit]")
                    .textContent === "بررسی نتیجه",
        );
        assert.equal(f.state.mutations, 1);
        f.submit("#post-form");
        await waitFor(() => !f.doc.querySelector("#post-form"));
        assert.equal(f.state.posts.length, 1);
        assert.equal(f.state.mutations, 1);
    } finally {
        f.dom.window.close();
    }
});

test("real CKEditor preserves untouched legacy HTML and sanitizes edited exports", async () => {
    const f = await fixture({ rich: true });
    try {
        const original =
            '<p dir="rtl" style="text-align:center"><strong>متن قدیمی</strong></p><table><tbody><tr><td>جدول قدیمی</td></tr></tbody></table>';
        f.state.posts.push({
            nid: "9",
            cat_id: "61",
            news_heading: "عنوان قبلی",
            news_date: "زیرعنوان",
            news_description: original,
        });
        await f.login();
        await waitFor(() => f.doc.querySelector('[data-route="posts"]'));
        f.click('[data-route="posts"]');
        await waitFor(() => f.doc.querySelector('[data-route="post/9"]'));
        f.click('[data-route="post/9"]');
        await waitFor(
            () =>
                f.doc.querySelector(".ck-editor__editable") &&
                !f.doc.querySelector("#post-form button[type=submit]").disabled,
        );
        f.input("[name=news_heading]", "عنوان تازه");
        f.submit("#post-form");
        await waitFor(() => !f.doc.querySelector("#post-form"));
        assert.equal(f.state.posts[0].news_description, original);
        f.click('[data-route="post/9"]');
        await waitFor(
            () =>
                f.doc.querySelector(".ck-editor__editable") &&
                !f.doc.querySelector("#post-form button[type=submit]").disabled,
        );
        const editor = f.state.richEditor;
        const toolbar = f.doc.querySelector(".ck-toolbar__items");
        const iconButtons = [...toolbar.querySelectorAll("button")].filter(
            (button) => button.querySelector("svg.ck-icon"),
        );
        assert.ok(
            iconButtons.length >= 18,
            `expected visible CKEditor SVG icons, got ${iconButtons.length}`,
        );
        for (const label of [
            "پیوند",
            "بارگذاری تصویر",
            "جدول",
            "درشت",
            "کج",
            "زیرخط",
            "فهرست",
        ]) {
            const button = [...toolbar.querySelectorAll("button")].find(
                (node) =>
                    node.getAttribute("aria-label") === label ||
                    node.title === label,
            );
            assert.ok(button, `missing ${label} toolbar button`);
            const svg = button.querySelector("svg.ck-icon");
            assert.ok(svg, `${label} has no SVG icon`);
            assert.ok(
                svg.querySelector("path,rect,circle,line,polyline,polygon"),
                `${label} SVG has no drawable shape`,
            );
        }
        const videoButton = f.doc.querySelector(".divan-video-button");
        assert.ok(videoButton.querySelector("svg path,svg rect"));
        assert.equal(
            f.doc
                .querySelector(".ck-editor__editable")
                .getAttribute("aria-label"),
            "متن مطلب",
        );
        assert.ok(editor.plugins.has("SourceEditing"));
        assert.ok(editor.plugins.has("Table"));
        assert.ok(editor.plugins.has("ImageInsertViaUrl"));
        editor.setData("<p>تغییر</p>");
        editor.getData = () =>
            '<p>متن ویرایش‌شده</p><img src="x" onerror="window.pwned=1"><script>window.pwned=1</script>';
        f.submit("#post-form");
        await waitFor(() => !f.doc.querySelector("#post-form"));
        assert.equal(
            f.state.posts[0].news_description,
            '<p>متن ویرایش‌شده</p><img src="x">',
        );
        assert.equal(f.dom.window.pwned, undefined);
    } finally {
        f.dom.window.close();
    }
});

test("CKEditor source mode saves table formatting and keeps unsaved source through expired login", async () => {
    const f = await fixture({ rich: true });
    try {
        await f.login();
        await waitFor(() => f.doc.querySelector('[data-route="post-new"]'));
        f.click('[data-route="post-new"]');
        await waitFor(
            () =>
                f.doc.querySelector(".ck-editor__editable") &&
                !f.doc.querySelector("#post-form button[type=submit]").disabled,
        );
        f.input("[name=news_heading]", "جدول");
        f.input("[name=news_date]", "زیرعنوان");
        const editor = f.state.richEditor;
        const source = editor.plugins.get("SourceEditing");
        source.isSourceEditingMode = true;
        f.input(
            ".ck-source-editing-area textarea",
            '<p style="color:red">متن فارسی</p><table><tbody><tr><td>خانه جدول</td></tr></tbody></table>',
        );
        f.state.expired = true;
        f.submit("#post-form");
        await waitFor(() => !f.doc.querySelector("#login").hidden);
        assert.equal(f.state.mutations, 0);
        await f.login();
        assert.ok(
            f.doc
                .querySelector(".ck-source-editing-area textarea")
                .value.includes("خانه جدول"),
        );
        f.submit("#post-form");
        await waitFor(
            () =>
                f.state.posts.length === 1 &&
                !f.doc.querySelector("#post-form"),
        );
        const body = f.state.posts[0].news_description;
        assert.match(body, /<table/);
        assert.match(body, /خانه جدول/);
        assert.match(body, /color:red/);
    } finally {
        f.dom.window.close();
    }
});

test("post editor inserts an uploaded host video from its media library", async () => {
    const f = await fixture({ rich: true });
    try {
        f.state.videos = [
            {
                name: "clip.mp4",
                url: "/upload/news-media/clip.mp4",
                mime_type: "video/mp4",
                created_at: "2026-10-08T10:00:00Z",
            },
        ];
        await f.login();
        await waitFor(() => f.doc.querySelector('[data-route="post-new"]'));
        f.click('[data-route="post-new"]');
        await waitFor(
            () =>
                f.doc.querySelector(".ck-editor__editable") &&
                !f.doc.querySelector("#post-form button[type=submit]").disabled,
        );
        const videoAction = f.doc.querySelector(".divan-video-button");
        assert.ok(videoAction);
        assert.equal(videoAction.closest(".ck-toolbar__items") !== null, true);
        assert.equal(
            videoAction.getAttribute("aria-label"),
            "بارگذاری و درج ویدیو از هاست",
        );
        f.click(".divan-video-button");
        await waitFor(() => f.doc.querySelector("[data-insert-video]"));
        f.click("[data-insert-video]");
        await waitFor(() => !f.doc.querySelector(".media-dialog"));
        assert.match(
            f.state.richEditor.getData(),
            /<video[^>]*src="https:\/\/divanAnsar\.ir\/upload\/news-media\/clip\.mp4"/,
        );
    } finally {
        f.dom.window.close();
    }
});

test("post editor inserts an uploaded host image from its media library", async () => {
    const f = await fixture({ rich: true });
    try {
        f.state.media = [
            {
                name: "picture.jpg",
                url: "/upload/news-media/picture.jpg",
                type: "image",
                mime_type: "image/jpeg",
                created_at: "2026-10-09T10:00:00Z",
            },
        ];
        await f.login();
        await waitFor(() => f.doc.querySelector('[data-route="post-new"]'));
        f.click('[data-route="post-new"]');
        await waitFor(
            () =>
                f.doc.querySelector(".ck-editor__editable") &&
                !f.doc.querySelector("#post-form button[type=submit]").disabled,
        );
        const imageAction = f.doc.querySelector(".divan-image-button");
        assert.ok(imageAction);
        assert.equal(imageAction.closest(".ck-toolbar__items") !== null, true);
        assert.equal(
            imageAction.getAttribute("aria-label"),
            "بارگذاری و درج تصویر از هاست",
        );
        f.click(".divan-image-button");
        await waitFor(() => f.doc.querySelector("[data-insert-image]"));
        f.click("[data-insert-image]");
        await waitFor(() => !f.doc.querySelector(".media-dialog"));
        assert.match(
            f.state.richEditor.getData(),
            /<img[^>]*src="https:\/\/divanAnsar\.ir\/upload\/news-media\/picture\.jpg"/,
        );
    } finally {
        f.dom.window.close();
    }
});

test("panel media library lists, renames and deletes uploaded assets", async () => {
    const f = await fixture();
    try {
        f.state.media = [
            {
                name: "image.png",
                url: "/upload/news-media/0123456789abcdef0123456789abcdef-image.png",
                type: "image",
                mime_type: "image/png",
                size_bytes: 1200,
                created_at: "2026-10-09T10:00:00Z",
            },
        ];
        await f.login();
        await waitFor(() => f.doc.querySelector('nav a[href="#media"]'));
        f.click('nav a[href="#media"]');
        await waitFor(() => f.doc.querySelector("#open-media-library"));
        assert.match(
            f.doc.querySelector(".media-library-grid").textContent,
            /image\.png/,
        );
        f.click("#open-media-library");
        await waitFor(() => f.doc.querySelector("[data-rename-media]"));
        assert.ok(f.doc.querySelector("[data-delete-media]"));
    } finally {
        f.dom.window.close();
    }
});

test("admin sees support table and clicks to chat view to answer multiple times", async () => {
    const f = await fixture();
    try {
        await f.login();
        await waitFor(() => f.doc.querySelector('nav a[href="#support"]'));
        f.click('nav a[href="#support"]');
        await waitFor(() => f.doc.querySelector(".support-table tbody tr"));
        assert.match(
            f.doc.querySelector(".support-table").textContent,
            /کاربر آزمایشی/,
        );
        assert.match(
            f.doc.querySelector(".support-table").textContent,
            /09123456789/,
        );
        assert.ok(f.doc.querySelector(".badge-pending"), "shows pending badge");
        assert.match(
            f.doc.querySelector(".support-preview").textContent,
            /پیشنهاد فارسی/,
        );
        f.click('.support-row[data-route="support/1"]');
        await waitFor(() => f.doc.querySelector(".support-chat"));
        assert.match(
            f.doc.querySelector(".support-chat-user").textContent,
            /کاربر آزمایشی/,
        );
        assert.match(
            f.doc.querySelector(".chat-bubble-user").textContent,
            /پیشنهاد فارسی/,
        );
        f.input('[data-support-reply="1"] textarea', "پاسخ اول روشن");
        f.submit('[data-support-reply="1"]');
        f.submit('[data-support-reply="1"]');
        await waitFor(
            () => f.state.supportMessages[0].reply === "پاسخ اول روشن",
        );
        assert.equal(f.state.supportMessages[0].replies?.length, 1);
        await waitFor(
            () =>
                f.doc.querySelector('[data-support-reply="1"] textarea') &&
                !f.doc.querySelector('[data-support-reply="1"] textarea')
                    .disabled,
        );
        f.input('[data-support-reply="1"] textarea', "پاسخ دوم تکمیلی");
        f.submit('[data-support-reply="1"]');
        await waitFor(
            () =>
                f.state.supportMessages[0].reply === "پاسخ دوم تکمیلی" &&
                f.state.supportMessages[0].replies?.length === 2,
        );
        f.dom.window.prompt = () => "پاسخ دوم ویرایش شده";
        await waitFor(() => f.doc.querySelector('[data-edit-reply="2"]'));
        f.click('[data-edit-reply="2"]');
        await waitFor(
            () => f.state.supportMessages[0].reply === "پاسخ دوم ویرایش شده",
        );
        f.click('[data-delete-reply="2"]');
        await waitFor(
            () =>
                f.state.supportMessages[0].replies?.length === 1 &&
                f.state.supportMessages[0].reply === "پاسخ اول روشن",
        );
    } finally {
        f.dom.window.close();
    }
});

test("admin can review registered app accounts", async () => {
    const f = await fixture();
    await f.login();
    await waitFor(() => f.doc.querySelector('nav a[href="#users"]'));
    f.click('nav a[href="#users"]');
    await waitFor(() => f.doc.querySelector(".table-wrap tbody tr"));
    assert.match(
        f.doc.querySelector(".table-wrap").textContent,
        /کاربر آزمایشی/,
    );
    assert.match(f.doc.querySelector(".table-wrap").textContent, /09123456789/);
    assert.match(f.doc.querySelector(".table-wrap").textContent, /2/);
});

test("page editor uses real CKEditor, preserves original HTML and reconciles a lost response", async () => {
    const f = await fixture({ rich: true });
    try {
        await f.login();
        await waitFor(() => f.doc.querySelector('nav a[href="#pages"]'));
        f.click('nav a[href="#pages"]');
        await waitFor(() =>
            f.doc.querySelector('[data-route="page/first-talk"]'),
        );
        f.click('[data-route="page/first-talk"]');
        await waitFor(
            () =>
                f.doc.querySelector(".ck-editor__editable") &&
                !f.doc.querySelector("#page-form button[type=submit]").disabled,
        );
        f.input("[name=title]", "عنوان تازه");
        f.state.loseNextResponse = true;
        f.submit("#page-form");
        await waitFor(
            () =>
                f.doc.querySelector("#page-form button[type=submit]")
                    .textContent === "بررسی نتیجه",
        );
        assert.equal(f.state.pages[0].html_body, "<p>متن اولیه</p>");
        assert.equal(f.state.pages[0].revision, 2);
        assert.equal(f.state.richEditor.isReadOnly, true);
        f.submit("#page-form");
        await waitFor(() => !f.doc.querySelector("#page-form"));
        assert.equal(f.state.mutations, 1);
        f.click('[data-route="page/first-talk"]');
        await waitFor(
            () =>
                f.doc.querySelector(".ck-editor__editable") &&
                !f.doc.querySelector("#page-form button[type=submit]").disabled,
        );
        f.state.richEditor.setData("<p><strong>متن تازه</strong></p>");
        f.state.pages[0].revision++;
        f.submit("#page-form");
        await waitFor(() =>
            f.doc
                .querySelector("#page-form .form-message")
                .textContent.includes("تغییر"),
        );
        assert.equal(
            f.state.richEditor.getData(),
            "<p><strong>متن تازه</strong></p>",
        );
        assert.equal(f.state.richEditor.isReadOnly, false);
        assert.equal(f.state.pages[0].html_body, "<p>متن اولیه</p>");
    } finally {
        f.dom.window.close();
    }
});

test("admin can access app download card on home and app releases table page", async () => {
    const f = await fixture();
    try {
        await f.login();
        await waitFor(() => f.doc.querySelector(".app-quick-card"));
        assert.match(
            f.doc.querySelector(".app-quick-card").textContent,
            /دانلود فایل APK/,
        );
        assert.ok(f.doc.querySelector(".topbar-download"));
        assert.match(
            f.doc.querySelector(".topbar-download").getAttribute("href"),
            /mobile-api\.php\?action=app_download/,
        );
        f.click('nav a[href="#app"]');
        await waitFor(() => f.doc.querySelector("#app-upload-form"));
        assert.match(
            f.doc.querySelector(".table-wrap").textContent,
            /divan-ansaralhossein\.apk/,
        );
        assert.match(f.doc.querySelector("#content").textContent, /دانلود APK/);
        assert.match(
            f.doc.querySelector("#content").textContent,
            /جدول نسخه‌های اپلیکیشن/,
        );
        assert.ok(f.doc.querySelector("#scan-host-apks"));
        f.click("#scan-host-apks");
        await waitFor(() => f.state.appScanned);
        assert.equal(f.state.appScanned, true);
        f.input("#app-upload-form [name=version]", "0.1.1");
        const fileInput = f.doc.querySelector(
            "#app-upload-form [name=app_apk]",
        );
        const file = new f.dom.window.File(
            ["dummy apk"],
            "divan-ansaralhossein-v0.1.1.apk",
            { type: "application/vnd.android.package-archive" },
        );
        Object.defineProperty(fileInput, "files", { value: [file] });
        f.submit("#app-upload-form");
        await waitFor(() => f.state.appUploaded);
        assert.equal(f.state.appUploaded, true);
    } finally {
        f.dom.window.close();
    }
});

test("category list reorders with buttons, pointer, and keyboard and auto-saves", async () => {
    const f = await fixture();
    try {
        f.state.categories.push({
            cid: "62",
            category_name: "دسته دوم",
            category_image: "two.png",
            author: "نویسنده",
            status: "1",
        });
        await f.login();
        await waitFor(() => f.doc.querySelector('[data-route="categories"]'));
        f.click('[data-route="categories"]');
        await waitFor(() => f.doc.querySelector("#category-list"));
        assert.equal(f.doc.querySelector(".category-card"), null);
        const order = () =>
            [...f.doc.querySelectorAll("[data-category-id]")].map(
                (r) => r.dataset.categoryId,
            );

        // Test Move Down button
        const firstDown = f.doc.querySelector(
            '[data-category-id="61"] .btn-order-down',
        );
        assert.ok(firstDown);
        assert.equal(
            f.doc.querySelector('[data-category-id="61"] .btn-order-up')
                .disabled,
            true,
        );
        firstDown.click();
        assert.deepEqual(order(), ["62", "61"]);
        await waitFor(() =>
            f.doc
                .querySelector("#category-order-status")
                .textContent.includes("ذخیره شد"),
        );

        // Move back with Move Up button
        const secondUp = f.doc.querySelector(
            '[data-category-id="61"] .btn-order-up',
        );
        secondUp.click();
        assert.deepEqual(order(), ["61", "62"]);
        await waitFor(() =>
            f.doc
                .querySelector("#category-order-status")
                .textContent.includes("ذخیره شد"),
        );

        const handle = f.doc.querySelector(".category-drag");
        handle.setPointerCapture = () => {};
        f.doc.elementFromPoint = () =>
            f.doc.querySelector('[data-category-id="62"]');
        handle.dispatchEvent(
            new f.dom.window.MouseEvent("pointerdown", {
                clientY: 0,
                button: 0,
            }),
        );
        f.dom.window.scrollBy = () => {};
        handle.dispatchEvent(
            new f.dom.window.MouseEvent("pointermove", {
                clientY: 100,
                clientX: 100,
            }),
        );
        handle.dispatchEvent(new f.dom.window.MouseEvent("pointerup"));
        assert.deepEqual(order(), ["62", "61"]);
        await waitFor(() =>
            f.doc
                .querySelector("#category-order-status")
                .textContent.includes("ذخیره شد"),
        );
        assert.deepEqual(
            f.state.categories.map((c) => c.cid),
            ["62", "61"],
        );

        handle.dispatchEvent(
            new f.dom.window.KeyboardEvent("keydown", {
                key: "ArrowUp",
                bubbles: true,
                cancelable: true,
            }),
        );
        assert.deepEqual(order(), ["61", "62"]);
        await waitFor(() =>
            f.doc
                .querySelector("#category-order-status")
                .textContent.includes("ذخیره شد"),
        );
    } finally {
        f.dom.window.close();
    }
});
