// ==========================================================
// LOGIN
// Sender brugernavn og adgangskode til serveren. Er de rigtige,
// sætter serveren en login-cookie, og vi går videre til farmen.
// ==========================================================

const loginForm = document.querySelector("#login-form");
const loginFejl = document.querySelector("#login-fejl");
const loginKnap = loginForm.querySelector("button[type=submit]");

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault(); // send IKKE formularen på den gammeldags måde

  loginFejl.hidden = true;
  loginKnap.disabled = true;
  loginKnap.textContent = "Logger ind …";

  try {
    await api("POST", "/api/login", {
      brugernavn: loginForm.brugernavn.value.trim(),
      adgangskode: loginForm.adgangskode.value
    });
    window.location.href = "farm.html";
  } catch (fejl) {
    loginFejl.textContent = fejl.message;
    loginFejl.hidden = false;
    loginForm.adgangskode.value = "";
    loginForm.adgangskode.focus();
  } finally {
    loginKnap.disabled = false;
    loginKnap.textContent = "Log ind";
  }
});

// Er man allerede logget ind, går vi direkte til farmen
api("GET", "/api/mig")
  .then(() => {
    window.location.href = "farm.html";
  })
  .catch(() => {
    // Ikke logget ind – bliv på login-siden
  });
