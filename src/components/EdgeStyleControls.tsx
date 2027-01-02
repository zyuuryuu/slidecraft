/**
 * EdgeStyleControls.tsx — A compact panel to tweak one diagram edge's style:
 * line width, solid/dashed, arrowhead, colour, and the start/end port (move where the arrow
 * attaches). Writes back into the diagram YAML/JSON (format-preserving), so it
 * shares the single source of truth with the text editor and the canvas.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { readDirection } from "../engine/diagram-look-edit";
import { loadDiagramYaml } from "../engine/diagram-yaml";
import { dumpDiagramLikeSource } from "../engine/mermaid-to-diagram";

interface RawEdge {
  from: string;
  to: string;
  style?: Record<string, unknown>;
}
interface RawDiagram {
  nodes?: { id?: unknown; label?: unknown }[];
  edges?: RawEdge[];
  [k: string]: unknown;
}

export default function EdgeStyleControls({
  diagramYaml,
  onChange,
}: {
  diagramYaml: string;
  onChange: (yaml: string) => void;
}) {
  const { t } = useTranslation();
  const [sel, setSel] = useState(0);

  let edges: RawEdge[];
  let nodes: RawDiagram["nodes"];
  try {
    const raw = (loadDiagramYaml(diagramYaml) ?? {}) as RawDiagram;
    edges = raw.edges ?? [];
    nodes = raw.nodes;
  } catch {
    return null;
  }
  if (edges.length === 0) return null;

  const nameOf = (id: string) => String(nodes?.find((n) => String(n.id) === String(id))?.label || id); // #990: not the id
  const idx = Math.min(sel, edges.length - 1);
  const style = (edges[idx].style ?? {}) as {
    width?: number;
    dash?: boolean;
    arrow?: boolean;
    color?: string;
    srcPort?: number;
  };

  const hasHeads = readDirection(diagramYaml, "diagram") !== null; // a sequence message always has one

  const patch = (p: Record<string, unknown>) => {
    try {
      const obj = (loadDiagramYaml(diagramYaml) ?? {}) as RawDiagram;
      const edge = obj.edges?.[idx];
      if (!edge) return;
      const next: Record<string, unknown> = { ...(edge.style ?? {}), ...p };
      // drop keys set back to their default to keep the YAML tidy
      if (next.dash === false) delete next.dash;
      if (next.arrow === true) delete next.arrow;
      if (next.srcPort === 0) delete next.srcPort;
      edge.style = next;
      onChange(dumpDiagramLikeSource(obj, diagramYaml));
    } catch {
      /* ignore malformed YAML */
    }
  };

  const lbl = "text-[11px] text-faint";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-faint uppercase tracking-wider">{t("edgeStyle.arrowStyle")}</span>
        <select
          value={idx}
          onChange={(e) => setSel(Number(e.target.value))}
          className="flex-1 px-1.5 py-0.5 bg-field border border-edge rounded text-[11px] text-fg"
        >
          {edges.map((e, i) => (
            <option key={i} value={i}>
              {nameOf(e.from)} → {nameOf(e.to)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-3 flex-wrap text-[11px] text-fg2">
        <label className="flex items-center gap-1">
          <span className={lbl}>{t("edgeStyle.width")}</span>
          <input
            type="number"
            min={1}
            max={8}
            step={0.5}
            value={style.width ?? 2}
            onChange={(e) => patch({ width: Number(e.target.value) })}
            className="w-12 px-1 py-0.5 bg-field border border-edge rounded text-fg"
          />
        </label>

        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={!!style.dash}
            onChange={(e) => patch({ dash: e.target.checked })}
          />
          <span>{t("edgeStyle.dashed")}</span>
        </label>

        {hasHeads && (
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={style.arrow !== false}
              onChange={(e) => patch({ arrow: e.target.checked })}
            />
            <span>{t("edgeStyle.arrowHead")}</span>
          </label>
        )}

        <label className="flex items-center gap-1">
          <span className={lbl}>{t("edgeStyle.color")}</span>
          <input
            type="color"
            value={style.color ?? "#94A3B8"}
            onChange={(e) => patch({ color: e.target.value })}
            className="w-6 h-5 bg-transparent border border-edge rounded p-0"
          />
        </label>
      </div>

      <label className="flex items-center gap-2 text-[11px] text-fg2">
        <span className={lbl}>{t("edgeStyle.startPosition")}</span>
        <input
          type="range"
          min={-0.45}
          max={0.45}
          step={0.05}
          value={style.srcPort ?? 0}
          onChange={(e) => patch({ srcPort: Number(e.target.value) })}
          className="flex-1"
        />
        <button
          onClick={() => patch({ srcPort: 0 })}
          className="text-[11px] text-muted hover:text-fg px-1"
          title={t("edgeStyle.resetStartPosition")}
        >
          ⟲
        </button>
      </label>
    </div>
  );
}
