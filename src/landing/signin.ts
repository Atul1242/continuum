import "./signin.css";
import { gsap } from "gsap";
import * as THREE from "three";
import NET from "vanta/dist/vanta.net.min";
import { el } from "../ui/dom";
import { api } from "../core/api";

// A dedicated split-screen sign-in: the animated network backdrop and the pitch
// on the left, the account form on the right. On success it hands off to the
// app at ?room=main.

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
type Mode = "signin" | "register";

export function renderSignIn(): void {
  const initial: Mode = new URL(location.href).searchParams.get("mode") === "register" ? "register" : "signin";
  document.title = "Sign in · Continuum";
  document.body.classList.add("signin-page");

  const panel = el("main", { class: "si-main" });
  document.body.replaceChildren(el("div", { class: "si" }, [buildAside(), panel]));

  let mode: Mode = initial;
  const render = (): void => {
    panel.replaceChildren(buildForm(mode, (next) => {
      mode = next;
      render();
    }));
  };
  render();

  if (!reduced) enhance();
}

function go(url: string): void {
  location.href = url;
}

function buildAside(): HTMLElement {
  return el("aside", { class: "si-aside" }, [
    el("div", { id: "si-vanta", class: "si-vanta" }),
    el("div", { class: "si-veil" }),
    el("div", { class: "si-aside-body" }, [
      el("a", {
        class: "si-brand si-in",
        href: "/",
        onClick: (e: Event) => {
          e.preventDefault();
          go("/");
        },
      }, [el("span", { class: "si-mark" }), el("span", {}, ["Continuum"])]),
      el("div", { class: "si-pitch si-in" }, [
        el("h2", {}, ["Your work, resumed — on every device."]),
        el("ul", { class: "si-points" }, [
          point("Cross-device resume, not just restore"),
          point("Offline-first, conflict-free sync"),
          point("Live presence and shared cursors"),
        ]),
      ]),
    ]),
  ]);
}

function point(text: string): HTMLElement {
  return el("li", {}, [el("span", { class: "si-pt" }), text]);
}

function buildForm(mode: Mode, setMode: (m: Mode) => void): HTMLElement {
  const name = input("text", "Ada Lovelace", "name");
  const email = input("email", "you@example.com", "email");
  const password = input("password", "At least 6 characters", mode === "register" ? "new-password" : "current-password");
  const error = el("div", { class: "si-error", hidden: true });
  const submit = el("button", { class: "si-submit", type: "submit" }, [mode === "register" ? "Create account" : "Sign in"]);

  const form = el("form", { class: "si-form" }, [
    el("div", { class: "si-fhead" }, [
      el("h1", {}, [mode === "register" ? "Create your account" : "Welcome back"]),
      el("p", {}, [
        mode === "register"
          ? "Start syncing your work across every device."
          : "Sign in to pick up where you left off.",
      ]),
    ]),
    el("div", { class: "si-tabs" }, [
      tab("signin", "Sign in", mode, setMode),
      tab("register", "Create account", mode, setMode),
    ]),
    ...(mode === "register" ? [field("Name", name)] : []),
    field("Email", email),
    field("Password", password),
    error,
    submit,
    el("div", { class: "si-alt" }, [
      el("button", { type: "button", class: "si-link", onClick: () => go(`${location.pathname}?room=main`) }, ["Continue as guest"]),
      el("button", { type: "button", class: "si-link", onClick: () => go("/") }, ["Back to home"]),
    ]),
  ]);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (submit.classList.contains("busy")) return;
    submit.classList.add("busy");
    error.setAttribute("hidden", "");
    const finish = (err?: unknown): void => {
      if (!err) {
        go(`${location.pathname}?room=main`);
        return;
      }
      submit.classList.remove("busy");
      error.textContent = err instanceof Error ? err.message : "Something went wrong";
      error.removeAttribute("hidden");
    };
    const req = mode === "register"
      ? api.register(email.value.trim(), name.value.trim(), password.value)
      : api.login(email.value.trim(), password.value);
    req.then(() => finish(), finish);
  });

  setTimeout(() => (mode === "register" ? name : email).focus(), 0);
  return form;
}

function input(type: string, placeholder: string, autocomplete: string): HTMLInputElement {
  return el("input", { class: "si-input", type, placeholder, autocomplete }) as HTMLInputElement;
}

function field(label: string, control: HTMLElement): HTMLElement {
  return el("label", { class: "si-field" }, [el("span", { class: "si-label" }, [label]), control]);
}

function tab(m: Mode, label: string, mode: Mode, setMode: (next: Mode) => void): HTMLElement {
  return el("button", {
    type: "button",
    class: `si-tab${mode === m ? " active" : ""}`,
    onClick: () => {
      if (mode !== m) setMode(m);
    },
  }, [label]);
}

function enhance(): void {
  try {
    NET({
      el: "#si-vanta",
      THREE,
      mouseControls: true,
      touchControls: true,
      gyroControls: false,
      minHeight: 200,
      minWidth: 200,
      scale: 1,
      scaleMobile: 1,
      color: 0x1f78ff,
      backgroundColor: 0x0a0d13,
      points: 10,
      maxDistance: 21,
      spacing: 18,
    });
  } catch {
    /* backdrop is optional */
  }
  gsap.from(".si-in", { opacity: 0, y: 16, duration: 0.8, ease: "power3.out", stagger: 0.12, delay: 0.1 });
  gsap.from(".si-form", { opacity: 0, y: 16, duration: 0.7, ease: "power3.out", delay: 0.18 });
}
