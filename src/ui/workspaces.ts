import type { AppContext } from "./context";
import { api, type WorkspaceSummary } from "../core/api";
import { workspaceId } from "../core/identity";
import { el, timeAgo, toast } from "./dom";

// A dropdown in the top bar for switching between workspaces, creating a new
// one, and deleting your own. Backed by the REST API; switching navigates to
// the chosen room so the app re-boots cleanly into it.

function chevron(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M6 9l6 6 6-6");
  svg.append(path);
  return svg;
}

export function renderWorkspaceSwitcher(app: AppContext): HTMLElement {
  const current = workspaceId();
  const menu = el("div", { class: "ws-menu", hidden: true });

  const trigger = el("button", {
    class: "ws-trigger",
    "aria-label": "Switch workspace",
    onClick: (e: Event) => {
      e.stopPropagation();
      toggle();
    },
  }, [chevron()]);

  function toggle(): void {
    if (!menu.hasAttribute("hidden")) {
      menu.setAttribute("hidden", "");
      return;
    }
    menu.removeAttribute("hidden");
    void load();
    const close = (ev: Event): void => {
      if (!menu.contains(ev.target as Node) && ev.target !== trigger) {
        menu.setAttribute("hidden", "");
        document.removeEventListener("click", close);
      }
    };
    setTimeout(() => document.addEventListener("click", close), 0);
  }

  function head(): HTMLElement {
    return el("div", { class: "ws-head" }, ["Workspaces"]);
  }

  async function load(): Promise<void> {
    menu.replaceChildren(head(), el("div", { class: "ws-empty" }, ["Loading…"]));
    try {
      const { workspaces } = await api.listWorkspaces();
      renderList(workspaces);
    } catch {
      menu.replaceChildren(head(), el("div", { class: "ws-empty" }, ["Couldn't reach the server"]));
    }
  }

  function renderList(list: WorkspaceSummary[]): void {
    const rows = list.map((ws) => {
      const row = el("button", {
        class: `ws-row${ws.id === current ? " active" : ""}`,
        onClick: () => go(ws.id),
      }, [
        el("div", { class: "ws-row-main" }, [
          el("div", { class: "ws-name" }, [ws.name]),
          el("div", { class: "ws-meta" }, [`${ws.update_count} edits · ${timeAgo(ws.updated_at)}`]),
        ]),
      ]);
      if (app.account && ws.owner_id === app.account.id) {
        row.append(el("span", {
          class: "ws-del",
          title: "Delete workspace",
          onClick: (e: Event) => {
            e.stopPropagation();
            void del(ws.id);
          },
        }, ["✕"]));
      }
      return row;
    });

    menu.replaceChildren(
      head(),
      el("div", { class: "ws-list" }, rows.length ? rows : [el("div", { class: "ws-empty" }, ["No workspaces yet"])]),
      createRow(),
    );
  }

  function createRow(): HTMLElement {
    const input = el("input", {
      class: "ws-input",
      type: "text",
      placeholder: "New workspace…",
    }) as HTMLInputElement;
    const submit = (): void => {
      const name = input.value.trim();
      if (!name) return;
      api.createWorkspace(name).then(
        (r) => go(r.workspace.id),
        (err) => toast(err instanceof Error ? err.message : "Could not create workspace"),
      );
    };
    input.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") submit();
    });
    return el("div", { class: "ws-create" }, [
      input,
      el("button", { class: "btn primary", onClick: submit }, ["Create"]),
    ]);
  }

  function go(id: string): void {
    const url = new URL(location.href);
    url.searchParams.set("room", id);
    location.href = url.toString();
  }

  async function del(id: string): Promise<void> {
    try {
      await api.deleteWorkspace(id);
      if (id === current) {
        go("main");
        return;
      }
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not delete workspace");
    }
  }

  return el("div", { class: "ws" }, [trigger, menu]);
}
