import "./landing.css";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import * as THREE from "three";
import NET from "vanta/dist/vanta.net.min";
import { el } from "../ui/dom";

// The marketing landing page. It lives at "/" (no ?room); every call to action
// hands off to the app at /?room=main. The animated network backdrop (Vanta),
// smooth scroll (Lenis) and scroll reveals (GSAP) are a deliberate, isolated
// "front door" — the working dashboard stays plain and fast.

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
let lenis: Lenis | null = null;

interface Feature {
  title: string;
  body: string;
}

const FEATURES: Feature[] = [
  {
    title: "Resume across devices",
    body: "Selection, the workflow step you were on, scroll position and half-finished actions — reconstructed on the next screen, not just your saved file.",
  },
  {
    title: "Offline-first",
    body: "Keep editing with no connection. Everything is stored locally and reconciles automatically the moment you are back online.",
  },
  {
    title: "Live, together",
    body: "Presence, live cursors and conflict-free CRDT merges, so two people editing at once never overwrite each other.",
  },
  {
    title: "Durable by design",
    body: "Every change is an append-only update in the database, so your work survives a crash, a closed tab or a server restart.",
  },
];

export function renderLanding(): void {
  document.title = "Continuum — the workspace that resumes itself";
  document.body.classList.add("landing");
  document.body.replaceChildren(build());
  if (reduced) {
    document.body.classList.add("ready");
    return;
  }
  // Defer the heavy backdrop/animation a tick so first paint is instant.
  requestAnimationFrame(enhance);
}

function openApp(): void {
  location.href = `${location.pathname}?room=main`;
}

function openSignIn(mode?: "register"): void {
  const query = mode === "register" ? "?view=signin&mode=register" : "?view=signin";
  location.href = `${location.pathname}${query}`;
}

function anchor(id: string): (e: Event) => void {
  return (e: Event) => {
    e.preventDefault();
    const target = document.querySelector(id);
    if (!target) return;
    if (lenis) lenis.scrollTo(target as HTMLElement, { offset: -20 });
    else target.scrollIntoView({ behavior: "smooth" });
  };
}

function build(): HTMLElement {
  const nav = el("header", { class: "l-nav hero-in" }, [
    el("div", { class: "l-brand" }, [el("span", { class: "l-mark" }), el("span", {}, ["Continuum"])]),
    el("nav", { class: "l-nav-right" }, [
      el("a", { class: "l-nav-link", href: "#features", onClick: anchor("#features") }, ["Features"]),
      el("button", { class: "l-btn l-ghost", onClick: () => openSignIn() }, ["Sign in"]),
      el("button", { class: "l-btn l-primary", onClick: openApp }, ["Open the dashboard"]),
    ]),
  ]);

  const hero = el("section", { class: "l-hero" }, [
    el("div", { id: "vanta", class: "l-vanta" }),
    el("div", { class: "l-hero-veil" }),
    nav,
    el("div", { class: "l-hero-body" }, [
      el("div", { class: "l-badge hero-in" }, ["Local-first", el("span", { class: "l-dot" }), "real-time", el("span", { class: "l-dot" }), "cross-device"]),
      el("h1", { class: "l-title hero-in" }, [
        "Your work, exactly ",
        el("span", { class: "l-mark-accent" }, ["where you left it"]),
        ".",
      ]),
      el("p", { class: "l-sub hero-in" }, [
        "Continuum reconstructs your full working state — selection, workflow stage and unsaved edits — across devices, crashes and offline gaps. Not just the saved document.",
      ]),
      el("div", { class: "l-cta hero-in" }, [
        el("button", { class: "l-btn l-primary l-lg", onClick: openApp }, ["Open the dashboard"]),
        el("button", { class: "l-btn l-ghost l-lg", onClick: () => openSignIn("register") }, ["Create an account"]),
      ]),
    ]),
    el("div", { class: "l-scroll hero-in" }, ["Scroll to explore"]),
  ]);

  const features = el("section", { class: "l-features", id: "features" }, [
    el("div", { class: "l-head reveal" }, [
      el("h2", {}, ["Built to resume, not just restore"]),
      el("p", {}, ["Most apps reopen the last saved file. Continuum rebuilds what you were actually doing."]),
    ]),
    el("div", { class: "l-grid" }, FEATURES.map(card)),
  ]);

  const end = el("section", { class: "l-end" }, [
    el("h2", { class: "reveal" }, ["Pick up where you left off."]),
    el("button", { class: "l-btn l-primary l-lg reveal", onClick: openApp }, ["Open the dashboard"]),
  ]);

  const foot = el("footer", { class: "l-foot" }, [
    el("div", { class: "l-brand" }, [el("span", { class: "l-mark" }), el("span", {}, ["Continuum"])]),
    el("span", { class: "l-foot-dim" }, ["Built for the StateSync Web track"]),
  ]);

  return el("div", { id: "landing" }, [hero, features, end, foot]);
}

function card(f: Feature): HTMLElement {
  return el("div", { class: "l-card reveal" }, [
    el("span", { class: "l-card-dot" }),
    el("h3", {}, [f.title]),
    el("p", {}, [f.body]),
  ]);
}

function enhance(): void {
  try {
    NET({
      el: "#vanta",
      THREE,
      // Keep the desktop parallax, but let the page own touch gestures — with
      // touchControls on, the backdrop captures touch-drags on phones and the
      // page can't be scrolled over the full-height hero.
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      minHeight: 200,
      minWidth: 200,
      scale: 1,
      scaleMobile: 1,
      color: 0x1f78ff,
      backgroundColor: 0x0a0d13,
      points: 11,
      maxDistance: 23,
      spacing: 17,
    });
  } catch {
    /* backdrop is optional; the hero has a solid dark background regardless */
  }

  gsap.registerPlugin(ScrollTrigger);
  lenis = new Lenis({ duration: 1.1, smoothWheel: true });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((time: number) => lenis?.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);

  gsap.from(".hero-in", {
    y: 22,
    opacity: 0,
    duration: 0.9,
    ease: "power3.out",
    stagger: 0.1,
    delay: 0.15,
  });

  gsap.utils.toArray<HTMLElement>(".reveal").forEach((node) => {
    gsap.from(node, {
      y: 28,
      opacity: 0,
      duration: 0.7,
      ease: "power3.out",
      scrollTrigger: { trigger: node, start: "top 86%" },
    });
  });

  document.body.classList.add("ready");
}
