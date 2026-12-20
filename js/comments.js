(function () {
  const cfg = window.BOOGL_CONFIG || {};
  const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const ready = cfg.SUPABASE_URL && cfg.SUPABASE_KEY && window.supabase;
  const sb = ready ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, { auth: { persistSession: false } }) : null;
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

  // ---------- 한 줄 공감 ----------
  const box = document.getElementById("comments");
  if (box) {
    const slug = box.dataset.post;
    box.innerHTML = `
      <h2 class="cm-title">한 줄 공감</h2>
      <p class="cm-sub">비슷한 날을 보내고 계신가요? 가입 없이 한 줄 남겨 주세요.</p>
      <form id="cm-form" class="cm-form">
        <input id="cm-nick" maxlength="20" placeholder="닉네임" value="${esc(lsGet("boogl_nick") || "")}" required>
        <textarea id="cm-body" maxlength="300" rows="2" placeholder="내 생각이나 느낌을 한 줄 남겨 주세요 (300자 이내)" required></textarea>
        <div class="cm-row"><button class="cm-btn" type="submit">남기기</button></div>
        <p class="cm-hint" id="cm-hint">링크, 연락처, 욕설이 들어간 글은 자동으로 막힙니다.</p>
      </form>
      <ul id="cm-list" class="cm-list"><li class="cm-empty">불러오는 중…</li></ul>`;
    box.querySelector(".cm-list").before(Object.assign(document.createElement("p"), { className: "cm-order", textContent: "최근 공감부터 보여 드립니다." }));
    const listEl = document.getElementById("cm-list");
    const hint = document.getElementById("cm-hint");

    const PAGE = 20;
    let shown = 0, total = 0;
    const fmt = c => {
      const d = new Date(c.created_at);
      const date = `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,"0")}.${String(d.getDate()).padStart(2,"0")}`;
      return `<li class="cm-item"><div class="cm-meta"><b>${esc(c.nickname)}</b><span>${date}</span></div><p>${esc(c.body)}</p></li>`;
    };
    async function load(more) {
      if (!sb) { listEl.innerHTML = '<li class="cm-empty">댓글 기능을 준비하고 있습니다.</li>'; return; }
      if (!more) shown = 0;
      const { data, error, count } = await sb.from("comments").select("id, created_at, nickname, body", { count: "exact" })
        .eq("post_slug", slug).order("created_at", { ascending: false }).range(shown, shown + PAGE - 1);
      if (error) { listEl.innerHTML = '<li class="cm-empty">댓글을 불러오지 못했습니다.</li>'; return; }
      total = count || 0;
      const old = listEl.querySelector(".cm-more"); if (old) old.remove();
      if (!more) listEl.innerHTML = "";
      if (!total) { listEl.innerHTML = '<li class="cm-empty">첫 공감을 남겨 주세요.</li>'; setCount(); return; }
      listEl.insertAdjacentHTML("beforeend", data.map(fmt).join(""));
      shown += data.length;
      if (shown < total) {
        listEl.insertAdjacentHTML("beforeend", `<li class="cm-more"><button type="button">이전 공감 더 보기 (${total - shown}개)</button></li>`);
        listEl.querySelector(".cm-more button").onclick = () => load(true);
      }
      setCount();
    }
    function setCount() {
      const t = box.querySelector(".cm-title");
      t.textContent = total ? `한 줄 공감 ${total}` : "한 줄 공감";
    }

    document.getElementById("cm-form").onsubmit = async e => {
      e.preventDefault();
      if (!sb) return;
      const btn = e.target.querySelector("button");
      const nickname = document.getElementById("cm-nick").value.trim();
      const body = document.getElementById("cm-body").value.trim();
      if (!nickname || !body) return;
      btn.disabled = true; btn.textContent = "남기는 중…";
      const { error } = await sb.from("comments").insert({ post_slug: slug, nickname, body });
      btn.disabled = false; btn.textContent = "남기기";
      if (error) {
        const m = error.message || "";
        hint.className = "cm-hint cm-err";
        hint.textContent = m.includes("BLOCK_LINK") ? "링크나 연락처가 들어간 글은 남길 수 없습니다."
          : m.includes("BLOCK_WORD") ? "욕설이나 광고로 보이는 표현이 있어 남길 수 없습니다."
          : m.includes("TOO_FAST") ? "조금 천천히 남겨 주세요. 몇 분 뒤에 다시 시도해 주세요."
          : m.includes("DUPLICATE") ? "같은 내용이 이미 올라와 있습니다."
          : "남기지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
        return;
      }
      lsSet("boogl_nick", nickname);
      document.getElementById("cm-body").value = "";
      hint.className = "cm-hint cm-ok"; hint.textContent = "남겨 주셔서 고맙습니다.";
      load();
    };
    load();
  }

  // ---------- 새 글 알림 받기 ----------
  document.querySelectorAll(".subscribe").forEach(el => {
    el.innerHTML = `
      <h3 class="sb-title">새 글 알림 받기</h3>
      <p class="sb-sub">새 글이 올라오면 이메일로 알려 드립니다.</p>
      <form class="cm-row sb-form">
        <input type="email" placeholder="이메일 주소" required>
        <button class="cm-btn" type="submit">알림 받기</button>
      </form>
      <label class="sb-consent"><input type="checkbox"> 새 글 소식을 이메일로 받는 데 동의합니다. (언제든 해지 가능)</label>
      <p class="cm-hint"></p>`;
    const form = el.querySelector("form"), msg = el.querySelector(".cm-hint"), chk = el.querySelector(".sb-consent input");
    form.onsubmit = async e => {
      e.preventDefault();
      if (!sb) return;
      if (!chk.checked) { msg.className = "cm-hint cm-err"; msg.textContent = "수신 동의에 체크해 주세요."; return; }
      const btn = form.querySelector("button"); const email = form.querySelector("input").value.trim().toLowerCase();
      btn.disabled = true; btn.textContent = "등록 중…";
      const { error } = await sb.from("subscribers").insert({ email, consent: true });
      btn.disabled = false; btn.textContent = "알림 받기";
      if (error && !/duplicate|unique/i.test(error.message)) { msg.className = "cm-hint cm-err"; msg.textContent = "등록하지 못했습니다. 이메일 주소를 확인해 주세요."; return; }
      msg.className = "cm-hint cm-ok"; msg.textContent = "등록되었습니다. 새 글이 올라오면 알려 드릴게요.";
      form.reset(); chk.checked = false;
    };
  });

  // ---------- 첫 화면: 글별 댓글 수와 새 댓글 표시 ----------
  const postLinks = document.querySelectorAll('a.post[href^="/posts/"]');
  if (sb && postLinks.length) {
    sb.from("comments").select("post_slug, created_at").order("created_at", { ascending: false }).limit(2000).then(({ data, error }) => {
      if (error || !data) return;
      const cnt = {}, last = {};
      data.forEach(c => { cnt[c.post_slug] = (cnt[c.post_slug] || 0) + 1; if (!last[c.post_slug]) last[c.post_slug] = new Date(c.created_at); });
      const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
      postLinks.forEach(a => {
        const m = a.getAttribute("href").match(/posts\/(\d+)\.html/); if (!m) return;
        const n = cnt[m[1]]; if (!n) return;
        const date = a.querySelector(".pdate"); if (!date) return;
        let html = ` <span class="cmc">💬 ${n}</span>`;
        if (last[m[1]] && last[m[1]].getTime() > dayAgo) html += ` <span class="cmnew">N</span>`;
        date.insertAdjacentHTML("afterend", html);
      });
    });
  }
})();
