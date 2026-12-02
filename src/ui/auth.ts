import type { AppContext } from "./context";
import { api } from "../core/api";
import { el, initials } from "./dom";

// Sign-in / create-account modal, and the account control in the top bar.
// Accounts are optional: the app works as a guest, and signing in simply
// reloads so the whole app re-boots under the account's identity and cookie.

type Mode = "signin" | "register";

let escHandler: ((e: KeyboardEvent) => void) | null = null;

export function renderAccountControl(app: AppContext): HTMLElement {
  if (!app.account) {
    return el("button", { class: "btn primary account-signin", onClick: () => app.openAuth() }, ["Sign in"]);
  }

  const account = app.account;
  const menu = el("div", { class: "account-menu", hidden: true }, [
    el("div", { class: "account-info" }, [
      el("div", { class: "account-name" }, [account.name]),
      el("div", { class: "account-email" }, [account.email]),
    ]),
    el("button", { class: "btn ghost account-signout", onClick: () => app.signOut() }, ["Sign out"]),
  ]);

  const chip = el("button", {
    class: "account-chip",
    "aria-label": "Account",
    onClick: (e: Event) => {
      e.stopPropagation();
      if (menu.hasAttribute("hidden")) {
        menu.removeAttribute("hidden");
        const close = (): void => {
          menu.setAttribute("hidden", "");
          document.removeEventListener("click", close);
        };
        setTimeout(() => document.addEventListener("click", close), 0);
      } else {
        menu.setAttribute("hidden", "");
      }
    },
  }, [el("span", { class: "avatar", style: `--c:${account.color}` }, [initials(account.name)])]);

  return el("div", { class: "account" }, [chip, menu]);
}

export function openAuthModal(initial: Mode = "signin"): void {
  closeAuthModal();
  let mode: Mode = initial;
  let busy = false;

  const overlay = el("div", { id: "auth-overlay" });
  const card = el("div", { class: "auth-card" });
  overlay.append(card);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeAuthModal();
  });
  escHandler = (e) => {
    if (e.key === "Escape") closeAuthModal();
  };
  document.addEventListener("keydown", escHandler);

  function render(): void {
    const emailInput = el("input", {
      class: "field-input", type: "email", id: "auth-email",
      placeholder: "you@example.com", autocomplete: "email",
    }) as HTMLInputElement;
    const passInput = el("input", {
      class: "field-input", type: "password", id: "auth-pass", placeholder: "At least 6 characters",
      autocomplete: mode === "register" ? "new-password" : "current-password",
    }) as HTMLInputElement;
    const nameInput = el("input", {
      class: "field-input", type: "text", id: "auth-name", placeholder: "Ada Lovelace", autocomplete: "name",
    }) as HTMLInputElement;
    const error = el("div", { class: "auth-error", hidden: true });
    const submit = el("button", { class: "btn primary auth-submit" }, [
      mode === "register" ? "Create account" : "Sign in",
    ]);

    const form = el("form", { class: "auth-form" }, [
      ...(mode === "register" ? [field("Name", nameInput)] : []),
      field("Email", emailInput),
      field("Password", passInput),
      error,
      submit,
    ]);

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      submit.classList.add("disabled");
      error.setAttribute("hidden", "");
      const done = (err?: unknown): void => {
        if (!err) {
          location.reload();
          return;
        }
        busy = false;
        submit.classList.remove("disabled");
        error.textContent = err instanceof Error ? err.message : "Something went wrong";
        error.removeAttribute("hidden");
      };
      const email = emailInput.value.trim();
      const password = passInput.value;
      const action =
        mode === "register"
          ? api.register(email, nameInput.value.trim(), password)
          : api.login(email, password);
      action.then(() => done(), done);
    });

    card.replaceChildren(
      el("div", { class: "auth-head" }, [
        el("span", { class: "auth-mark" }),
        el("div", {}, [
          el("div", { class: "auth-title" }, [mode === "register" ? "Create your account" : "Welcome back"]),
          el("div", { class: "auth-sub" }, ["Continuum keeps your dashboards in sync"]),
        ]),
      ]),
      el("div", { class: "tabs auth-tabs" }, [tabBtn("signin", "Sign in"), tabBtn("register", "Create account")]),
      form,
      el("button", { class: "auth-guest", onClick: () => closeAuthModal() }, ["Continue as guest"]),
    );
    (mode === "register" ? nameInput : emailInput).focus();
  }

  function tabBtn(m: Mode, label: string): HTMLElement {
    return el("button", {
      type: "button",
      class: `tab${mode === m ? " active" : ""}`,
      onClick: () => {
        if (mode === m) return;
        mode = m;
        render();
      },
    }, [label]);
  }

  render();
  document.body.append(overlay);
}

export function closeAuthModal(): void {
  document.getElementById("auth-overlay")?.remove();
  if (escHandler) {
    document.removeEventListener("keydown", escHandler);
    escHandler = null;
  }
}

function field(label: string, input: HTMLElement): HTMLElement {
  return el("label", { class: "field" }, [el("span", { class: "field-label" }, [label]), input]);
}
