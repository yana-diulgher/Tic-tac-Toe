const $ = (id) => document.getElementById(id);
let mode;
function switchForm(value) {
  mode = value;
  const reg = mode === "register";
  $("formTitle").textContent = reg ? "Создать профиль" : "С возвращением!";
  $("intro").textContent = reg
    ? "Выбери никнейм и начни игру."
    : "Войди, чтобы продолжить игру.";
  $("registerTab").classList.toggle("active", reg);
  $("loginTab").classList.toggle("active", !reg);
  $("confirmGroup").hidden = !reg;
  $("confirm").required = reg;
  $("hint").hidden = !reg;
  $("password").minLength = reg ? 7 : 0;
  $("password").autocomplete = reg ? "new-password" : "current-password";
  $("submitBtn").textContent = reg ? "Создать аккаунт ↗" : "Войти ↗";
  $("message").textContent = "";
}
$("loginTab").onclick = () => switchForm("login");
$("registerTab").onclick = () => switchForm("register");
$("toggle").onclick = () => {
  const show = $("password").type === "password";
  $("password").type = $("confirm").type = show ? "text" : "password";
  $("toggle").textContent = show ? "Скрыть" : "Показать";
};
$("authForm").onsubmit = async (e) => {
  e.preventDefault();
  if (mode === "register" && $("password").value !== $("confirm").value) {
    $("message").textContent = "Пароли не совпадают";
    return;
  }
  $("submitBtn").disabled = true;
  $("loginTab").disabled = $("registerTab").disabled = true;
  try {
    const res = await fetch("/" + mode, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: $("username").value.trim(),
        password: $("password").value,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || "Ошибка сервера");
    location.assign("/profile");
  } catch (err) {
    $("message").textContent = err.message;
  } finally {
    $("submitBtn").disabled =
      $("loginTab").disabled =
      $("registerTab").disabled =
        false;
  }
};
switchForm(
  new URLSearchParams(location.search).get("mode") === "login"
    ? "login"
    : "register",
);
