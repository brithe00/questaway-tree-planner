import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from "react"

import { tree, type Colour, type NodeId, type NodeKind, type TreeNode } from "@/lib/tree"

const RADIUS: Record<NodeKind, number> = { small: 7.7, large: 11, blackhole: 16.5, keystone: 24.2 }
const DIM: Record<Colour, string> = {
  attack: "#7d2f36",
  defence: "#2f4d7d",
  life: "#2f7d43",
  elemental: "#7d5a2f",
  chaos: "#5a2f7d",
  pace: "#2f6f7d",
}
const LIT: Record<Colour, string> = {
  attack: "#ff3b47",
  defence: "#3b8dff",
  life: "#39e05a",
  elemental: "#ffb02e",
  chaos: "#b04dff",
  pace: "#2fd8e8",
}
const KIND_COLOUR: Record<NodeKind, string> = {
  small: "#4a2f7d",
  large: "#9269e8",
  blackhole: "#ffb257",
  keystone: "#f56fce",
}
const LIT_FALLBACK = "#63d63a"

const bounds = (() => {
  const xs = [...tree.nodes.values()].map((n) => n.x)
  const ys = [...tree.nodes.values()].map((n) => n.y)
  const pad = 60
  return {
    x: Math.min(...xs) - pad,
    y: Math.min(...ys) - pad,
    w: Math.max(...xs) - Math.min(...xs) + pad * 2,
    h: Math.max(...ys) - Math.min(...ys) + pad * 2,
  }
})()

type View = { x: number; y: number; w: number; h: number }

type Props = {
  owned: ReadonlySet<NodeId>
  broken: ReadonlySet<NodeId>
  selected: NodeId | null
  onHover: (id: NodeId | null) => void
  onSelect: (id: NodeId | null) => void
}

export function TreeMap({ owned, broken, selected, onHover, onSelect }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [view, setView] = useState<View>(bounds)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  useEffect(() => {
    const svg = svgRef.current!
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = svg.getBoundingClientRect()
      const factor = Math.exp(e.deltaY * 0.0015)
      setView((v) => {
        const scale = Math.max(v.w / rect.width, v.h / rect.height)
        const px = v.x + (e.clientX - rect.left - (rect.width - v.w / scale) / 2) * scale
        const py = v.y + (e.clientY - rect.top - (rect.height - v.h / scale) / 2) * scale
        const w = Math.min(bounds.w * 2, Math.max(150, v.w * factor))
        const k = w / v.w
        return { x: px - (px - v.x) * k, y: py - (py - v.y) * k, w, h: v.h * k }
      })
    }
    svg.addEventListener("wheel", onWheel, { passive: false })
    return () => svg.removeEventListener("wheel", onWheel)
  }, [])

  const unitsPerPixel = () => {
    const rect = svgRef.current!.getBoundingClientRect()
    return Math.max(view.w / rect.width, view.h / rect.height)
  }

  const onPointerDown = (e: PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, moved: false }
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    const k = unitsPerPixel()
    setView((v) => ({ ...v, x: v.x - dx * k, y: v.y - dy * k }))
    d.x = e.clientX
    d.y = e.clientY
  }
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (d?.moved) return
    const id = nodeIdAt(e.target)
    onSelect(id)
  }

  return (
    <svg
      ref={svgRef}
      className="size-full cursor-grab touch-none select-none active:cursor-grabbing"
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerOver={(e) => onHover(nodeIdAt(e.target))}
      onPointerLeave={() => onHover(null)}
      onDoubleClick={() => setView(bounds)}
    >
      <TreeLayer owned={owned} broken={broken} />
      {selected !== null && <SelectionRing node={tree.nodes.get(selected)!} />}
    </svg>
  )
}

function nodeIdAt(target: EventTarget): NodeId | null {
  const id = (target as Element).getAttribute?.("data-id")
  return id === null || id === undefined ? null : Number(id)
}

const TreeLayer = memo(function TreeLayer({
  owned,
  broken,
}: {
  owned: ReadonlySet<NodeId>
  broken: ReadonlySet<NodeId>
}) {
  const isOwned = (id: NodeId) => id === tree.start || owned.has(id)
  const edges = useMemo(
    () =>
      tree.edges.map(([a, b]) => {
        const na = tree.nodes.get(a)!
        const nb = tree.nodes.get(b)!
        const lit = isOwned(a) && isOwned(b)
        const colour = na.colour ?? nb.colour
        return (
          <line
            key={`${a}-${b}`}
            x1={na.x}
            y1={na.y}
            x2={nb.x}
            y2={nb.y}
            stroke={lit ? (colour ? LIT[colour] : LIT_FALLBACK) : "#ffffff"}
            strokeOpacity={lit ? 0.9 : 0.12}
            strokeWidth={lit ? 4 : 2}
          />
        )
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [owned],
  )

  return (
    <>
      <g>{edges}</g>
      <g>
        {[...tree.nodes.values()].map((n) => (
          <NodeDot key={n.id} node={n} owned={isOwned(n.id)} broken={broken.has(n.id)} />
        ))}
      </g>
    </>
  )
})

function NodeDot({ node, owned, broken }: { node: TreeNode; owned: boolean; broken: boolean }) {
  const r = RADIUS[node.kind]
  const isPortal = node.kind === "blackhole"
  const base = node.colour && !isPortal ? DIM[node.colour] : KIND_COLOUR[node.kind]
  const stroke = owned ? (node.colour && !isPortal ? LIT[node.colour] : LIT_FALLBACK) : base
  const fill = isPortal ? "#020203" : owned ? stroke : `${base}9e`
  return (
    <g>
      {node.kind === "keystone" && (
        <circle cx={node.x} cy={node.y} r={r + 7} fill="none" stroke={stroke} strokeOpacity={0.5} strokeWidth={3} strokeDasharray="3 5" />
      )}
      <circle
        data-id={node.id}
        cx={node.x}
        cy={node.y}
        r={r}
        fill={fill}
        stroke={broken ? "#ff2d2d" : stroke}
        strokeWidth={broken ? 5 : owned ? 3 : 2}
        className="cursor-pointer"
      />
    </g>
  )
}

function SelectionRing({ node }: { node: TreeNode }) {
  return (
    <circle
      cx={node.x}
      cy={node.y}
      r={RADIUS[node.kind] + 9}
      fill="none"
      stroke="#ffe39a"
      strokeWidth={3}
      pointerEvents="none"
    />
  )
}
