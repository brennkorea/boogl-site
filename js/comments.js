(function () {
  const box = document.getElementById("comments");
  if (!box) return;
  const slug = box.dataset.post;
  const cfg = window.BOOGL_CONFIG || {};
  const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  box.innerHTML = `
    <h2 class="cm-title">한 줄 공감</h2>
    <p class="cm-sub">비슷한 날을 보내고 계신가요? 한 줄 남겨 주세요.</p>
    <div id="cm-auth"></div>
    <ul id="cm-list" class="cm-list"><li class="cm-empty">불러오는 중…</li></ul>`;

  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_KEY || !window.supabase) {
    document.getElementById("cm-list").innerHTML = '<li class="cm-empty">댓글 기능을 준비하고 있습니다.</li>';
    return;
  }
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);
  const authEl = document.getElementById("cm-auth");
  const listEl = document.getElementById("cm-list");
  let user = null;

  async function load() {
    const { data, error } = await sb.from("comments")
      .select("id, created_at, nickname, body, user_id")
      .eq("post_slug", slug).order("created_at", { ascending: true }).limit(200);
    if (error) { listEl.innerHTML = '<li class="cm-empty">댓글을 불러오지 못했습니다.</li>'; return; }
    if (!data.length) { listEl.innerHTML = '<li class="cm-empty">첫 공감을 남겨 주세요.</li>'; return; }
    listEl.innerHTML = data.map(c => {
      const d = new Date(c.created_at);
      const date = `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,"0")}.${String(d.getDate()).padStart(2,"0")}`;
      const del = user && user.id === c.user_id ? `<button class="cm-del" data-id="${c.id}">삭제</button>` : "";
      return `<li class="cm-item"><div class="cm-meta"><b>${esc(c.nickname)}</b><span>${date}</span>${del}</div><p>${esc(c.body)}</p></li>`;
    }).join("");
  }

  function renderAuth() {
    if (!user) {
      authEl.innerHTML = `
        <div class="cm-login">
          ${cfg.GOOGLE_LOGIN ? '<button id="cm-google" class="cm-btn cm-google">구글로 시작하기</button><div class="cm-or">또는</div>' : ""}
          <form id="cm-mail" class="cm-row">
            <input type="email" id="cm-email" placeholder="이메일 주소" required>
            <button class="cm-btn" type="submit">로그인 링크 받기</button>
          </form>
          <p class="cm-hint" id="cm-hint">이메일로 온 링크를 누르거나, 메일 속 6자리 숫자를 넣으면 로그인됩니다. 비밀번호는 필요 없습니다.</p>
          <form id="cm-code" class="cm-row" style="display:none;margin-top:10px">
            <input id="cm-otp" inputmode="numeric" maxlength="8" placeholder="메일로 받은 숫자">
            <button class="cm-btn" type="submit">확인</button>
          </form>
        </div>`;
      document.getElementById("cm-code").onsubmit = async ev => {
        ev.preventDefault();
        const email = document.getElementById("cm-email").value.trim();
        const token = document.getElementById("cm-otp").value.trim();
        const hint = document.getElementById("cm-hint");
        if (!email || !token) return;
        let r = await sb.auth.verifyOtp({ email, token, type: "email" });
        if (r.error) r = await sb.auth.verifyOtp({ email, token, type: "signup" });
        if (r.error) { hint.className = "cm-hint cm-err"; hint.textContent = "숫자가 맞지 않거나 시간이 지났습니다. 다시 보내기를 눌러 새 메일을 받아 주세요."; }
      };
      const g = document.getElementById("cm-google");
      if (g) g.onclick = () => sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.href } });
      document.getElementById("cm-mail").onsubmit = async e => {
        e.preventDefault();
        const email = document.getElementById("cm-email").value.trim();
        const hint = document.getElementById("cm-hint");
        const btn = e.target.querySelector("button");
        btn.disabled = true; btn.textContent = "보내는 중…";
        hint.className = "cm-hint"; hint.textContent = "잠시만 기다려 주세요.";
        const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split("#")[0] } });
        if (error) {
          btn.disabled = false; btn.textContent = "로그인 링크 받기";
          hint.className = "cm-hint cm-err";
          hint.textContent = /rate|seconds|limit/i.test(error.message)
            ? "메일을 너무 자주 요청했습니다. 1분쯤 뒤에 다시 눌러 주세요."
            : "링크를 보내지 못했습니다. 이메일 주소를 확인하고 다시 시도해 주세요.";
          return;
        }
        hint.className = "cm-hint cm-ok";
        hint.innerHTML = "✉️ <b>" + esc(email) + "</b>로 메일을 보냈습니다.<br>메일함에서 링크를 누르면 이 페이지로 돌아와 바로 글을 남길 수 있습니다. 메일이 안 보이면 스팸함도 확인해 주세요.";
        btn.textContent = "보냈습니다 ✓";
        document.getElementById("cm-code").style.display = "flex";
        let left = 60;
        const t = setInterval(() => {
          left--; btn.textContent = "다시 보내기 (" + left + "초)";
          if (left <= 0) { clearInterval(t); btn.disabled = false; btn.textContent = "다시 보내기"; }
        }, 1000);
      };
    } else {
      const saved = localStorageGet("boogl_nick") || "";
      authEl.innerHTML = `
        <form id="cm-form" class="cm-form">
          <input id="cm-nick" maxlength="20" placeholder="닉네임" value="${esc(saved)}" required>
          <textarea id="cm-body" maxlength="300" rows="2" placeholder="내 생각이나 느낌을 한 줄 남겨 주세요 (300자 이내)" required></textarea>
          <div class="cm-row"><button class="cm-btn" type="submit">남기기</button><button type="button" id="cm-out" class="cm-link">로그아웃</button></div>
        </form>`;
      document.getElementById("cm-out").onclick = async () => { await sb.auth.signOut(); };
      document.getElementById("cm-form").onsubmit = async e => {
        e.preventDefault();
        const nickname = document.getElementById("cm-nick").value.trim();
        const body = document.getElementById("cm-body").value.trim();
        if (!nickname || !body) return;
        localStorageSet("boogl_nick", nickname);
        const { error } = await sb.from("comments").insert({ post_slug: slug, nickname, body });
        if (error) { alert("남기지 못했습니다. 잠시 뒤 다시 시도해 주세요."); return; }
        document.getElementById("cm-body").value = "";
        load();
      };
    }
  }

  function localStorageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  listEl.addEventListener("click", async e => {
    const b = e.target.closest(".cm-del");
    if (!b || !confirm("이 댓글을 삭제할까요?")) return;
    await sb.from("comments").delete().eq("id", b.dataset.id);
    load();
  });

  sb.auth.onAuthStateChange((_ev, session) => { user = session ? session.user : null; renderAuth(); load(); });
  sb.auth.getSession().then(({ data }) => { user = data.session ? data.session.user : null; renderAuth(); load(); });
})();
