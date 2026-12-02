/**
 * Regression test for the "drag/drop silently no-ops" bug class.
 *
 * TaskCard calls `useSortable({ id })` internally. dnd-kit requires that
 * every sortable item has a `SortableContext` ancestor registering its id —
 * otherwise `onDragEnd` can still fire (via the enclosing DndContext +
 * droppable region), but intra-list reorder is a silent no-op because
 * dnd-kit has no index map to compute `over`'s position with.
 *
 * This bug shipped in Column.tsx's main list for the entire history of the
 * project and was only caught once the Reading list exposed the same wiring
 * side-by-side. A full DOM test with testing-library would catch it too,
 * but this project runs vitest in node mode (no jsdom) — so we assert the
 * invariant structurally: any component file that renders a list of
 * <TaskCard /> MUST contain a SortableContext in the same file.
 *
 * If this test fails you almost certainly forgot to wrap a new column /
 * list / subsection in SortableContext. Fix it there, not here.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const COMPONENTS_DIR = join(__dirname, "..", "components");

/**
 * Files that render <TaskCard /> but are intentionally NOT sortable today.
 * Each entry must carry a reason — "it's a display" isn't enough; the
 * ticket / follow-up that will un-allowlist it has to be named.
 *
 * - JiraTickets.tsx: Jira tab renders cards for reference only. Drag-reorder
 *   support is tracked separately (see conversation on 2026-11 — explicitly
 *   deferred by the user while fixing the Board column regression). When it
 *   gets wired, drop it from this list and the structural check will apply.
 */
const ALLOWED_UNSORTED = new Set<string>(["JiraTickets.tsx"]);

/**
 * Files that render TaskCard directly (not via `<TaskCard` being its own
 * declaration or a lone type import). We detect by looking for `<TaskCard`
 * JSX usage AND excluding the TaskCard.tsx file itself, which is the one
 * place `useSortable` lives.
 */
function componentFilesRenderingTaskCard(): string[] {
  const files = readdirSync(COMPONENTS_DIR).filter(
    (f) => f.endsWith(".tsx") && f !== "TaskCard.tsx",
  );
  return files.filter((f) => {
    const src = readFileSync(join(COMPONENTS_DIR, f), "utf8");
    return /<TaskCard[\s/>]/.test(src);
  });
}

describe("SortableContext coverage", () => {
  const renderingFiles = componentFilesRenderingTaskCard();

  it("found at least one component that renders <TaskCard />", () => {
    // Guards against the detection regex silently matching nothing (e.g.
    // after a rename). If this fails, update the heuristic above.
    expect(renderingFiles.length).toBeGreaterThan(0);
  });

  it.each(renderingFiles.filter((f) => !ALLOWED_UNSORTED.has(f)))(
    "%s wraps its <TaskCard /> list in a SortableContext",
    (file) => {
      const src = readFileSync(join(COMPONENTS_DIR, file), "utf8");
      // Both the import and at least one usage must be present. The import
      // alone isn't enough — a stale import after a refactor would pass.
      expect(src, `${file} is missing a SortableContext import`).toMatch(
        /from ["']@dnd-kit\/sortable["']/,
      );
      expect(src, `${file} imports but never uses <SortableContext>`).toMatch(
        /<SortableContext[\s>]/,
      );
    },
  );
});

/**
 * Secondary invariant: every file that renders <TaskCard /> must also be
 * reachable from a DndContext. We can't verify render-time ancestry in a
 * static test, but we can require the file either (a) declares its own
 * DndContext, or (b) is rendered inside Board.tsx, which is the single
 * DndContext host today. This catches the mistake of adding a new tab-level
 * component that forgets to be slotted inside Board's provider.
 */
describe("DndContext host coverage", () => {
  const boardSrc = readFileSync(join(COMPONENTS_DIR, "Board.tsx"), "utf8");
  const renderingFiles = componentFilesRenderingTaskCard();

  it("Board.tsx declares the shared DndContext", () => {
    expect(boardSrc).toMatch(/<DndContext[\s\S]/);
  });

  it.each(
    renderingFiles.filter((f) => f !== "Board.tsx" && !ALLOWED_UNSORTED.has(f)),
  )(
    "%s is rendered inside Board.tsx (or declares its own DndContext)",
    (file) => {
      const src = readFileSync(join(COMPONENTS_DIR, file), "utf8");
      const componentName = file.replace(/\.tsx$/, "");
      const ownsContext = /<DndContext[\s\S]/.test(src);
      const hostedByBoard = new RegExp(`<${componentName}[\\s/>]`).test(boardSrc);
      expect(
        ownsContext || hostedByBoard,
        `${file} renders <TaskCard /> but is neither referenced by Board.tsx nor declares its own DndContext — drag/drop will silently fail`,
      ).toBe(true);
    },
  );
});
