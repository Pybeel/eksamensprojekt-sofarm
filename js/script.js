// ==========================================================
// SCRIPT
// Indtil videre kun åbning af dialogen "Registrér tilgang".
// Her skal resten af logikken bygges: hente farmen fra
// serveren, drag-and-drop af søer og regler for flytning.
// ==========================================================

// Find knappen og dialogen i HTML'en
const nySoKnap = document.querySelector("#ny-so-knap");
const nySoDialog = document.querySelector("#ny-so-dialog");

// Åbn dialogen, når der klikkes på "+ Registrér tilgang"
if (nySoKnap && nySoDialog) {
  nySoKnap.addEventListener("click", () => {
    nySoDialog.showModal();
  });
}
