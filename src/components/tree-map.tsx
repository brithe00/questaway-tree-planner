import { LocateFixed, Maximize2, Minimize2, Minus, Plus } from "lucide-react"
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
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
const PREVIEW = "#ffe39a"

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
type Point = { x: number; y: number }

/** Scales the view by `factor` around a screen point, keeping that point still. The svg letterboxes the view (xMidYMid meet). */
function zoomView(v: View, rect: DOMRect, client: Point | null, factor: number): View {
  const at = client ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  const scale = Math.max(v.w / rect.width, v.h / rect.height)
  const px = v.x + (at.x - rect.left - (rect.width - v.w / scale) / 2) * scale
  const py = v.y + (at.y - rect.top - (rect.height - v.h / scale) / 2) * scale
  const w = Math.min(bounds.w * 2, Math.max(120, v.w * factor))
  const k = w / v.w
  return { x: px - (px - v.x) * k, y: py - (py - v.y) * k, w, h: v.h * k }
}

type Props = {
  owned: ReadonlySet<NodeId>
  broken: ReadonlySet<NodeId>
  preview: NodeId[]
  selected: NodeId | null
  onHover: (id: NodeId | null) => void
  /** A tap or click that was not a drag. `id` is null on empty space. */
  onActivate: (id: NodeId | null, pointerType: string) => void
  expanded: boolean
  onToggleExpanded: () => void
}

export function TreeMap({ owned, broken, preview, selected, onHover, onActivate, expanded, onToggleExpanded }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [view, setView] = useState<View>(bounds)
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<{ moved: boolean; pinch: number | null }>({ moved: false, pinch: null })

  const zoomAt = (client: Point | null, factor: number) => {
    const rect = svgRef.current!.getBoundingClientRect()
    setView((v) => zoomView(v, rect, client, factor))
  }

  useEffect(() => {
    const svg = svgRef.current!
    // Scrolling pans, like a design tool: a trackpad's two-finger scroll is how people move around.
    // A trackpad pinch arrives as a wheel event with ctrlKey set, so it zooms, as does Ctrl or Cmd + wheel.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = svg.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        setView((v) => zoomView(v, rect, { x: e.clientX, y: e.clientY }, Math.exp(Math.max(-50, Math.min(50, e.deltaY)) * 0.01)))
      } else {
        const lines = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
        const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * lines
        const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * lines
        setView((v) => {
          const k = Math.max(v.w / rect.width, v.h / rect.height)
          return { ...v, x: v.x + dx * k, y: v.y + dy * k }
        })
      }
    }
    svg.addEventListener("wheel", onWheel, { passive: false })
    return () => svg.removeEventListener("wheel", onWheel)
  }, [])

  const pan = (dx: number, dy: number) => {
    const rect = svgRef.current!.getBoundingClientRect()
    setView((v) => {
      const k = Math.max(v.w / rect.width, v.h / rect.height)
      return { ...v, x: v.x - dx * k, y: v.y - dy * k }
    })
  }

  const onPointerDown = (e: PointerEvent) => {
    // A primary pointer means no other is down: drop any whose pointerup never arrived.
    if (e.isPrimary) pointers.current.clear()
    svgRef.current!.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) gesture.current = { moved: false, pinch: null }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      gesture.current = { moved: true, pinch: Math.hypot(a.x - b.x, a.y - b.y) }
    }
  }

  const onPointerMove = (e: PointerEvent) => {
    const last = pointers.current.get(e.pointerId)
    if (!last) return
    const next = { x: e.clientX, y: e.clientY }
    const g = gesture.current
    if (pointers.current.size === 2 && g.pinch) {
      pointers.current.set(e.pointerId, next)
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      zoomAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, g.pinch / dist)
      g.pinch = dist
      return
    }
    if (!g.moved && Math.hypot(next.x - last.x, next.y - last.y) < 6) return
    g.moved = true
    pan(next.x - last.x, next.y - last.y)
    pointers.current.set(e.pointerId, next)
  }

  const onPointerUp = (e: PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size > 0 || gesture.current.moved) return
    // Pointer capture retargets the event to the svg, so look up what is under the finger.
    const hit = document.elementFromPoint(e.clientX, e.clientY)
    onActivate(hit ? nodeIdAt(hit) : null, e.pointerType)
  }

  const onPointerCancel = (e: PointerEvent) => {
    pointers.current.delete(e.pointerId)
  }

  return (
    <div className="relative size-full">
      <svg
        ref={svgRef}
        className="size-full cursor-grab touch-none select-none active:cursor-grabbing"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerOver={(e) => e.pointerType === "mouse" && onHover(nodeIdAt(e.target as Element))}
        onPointerLeave={() => onHover(null)}
      >
        <TreeLayer owned={owned} broken={broken} />
        <PreviewLayer path={preview} />
        {selected !== null && <SelectionRing node={tree.nodes.get(selected)!} />}
      </svg>
      <div className="absolute right-2 bottom-2 flex flex-col gap-1">
        <MapButton label={expanded ? "Quitter le plein écran" : "Plein écran"} onClick={onToggleExpanded}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </MapButton>
        <MapButton label="Zoomer" onClick={() => zoomAt(null, 0.7)}>
          <Plus />
        </MapButton>
        <MapButton label="Dézoomer" onClick={() => zoomAt(null, 1 / 0.7)}>
          <Minus />
        </MapButton>
        <MapButton label="Recentrer" onClick={() => setView(bounds)}>
          <LocateFixed />
        </MapButton>
      </div>
    </div>
  )
}

function MapButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon" variant="secondary" aria-label={label} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  )
}

function nodeIdAt(target: Element): NodeId | null {
  const id = target.getAttribute?.("data-id")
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
        <circle
          cx={node.x}
          cy={node.y}
          r={r + 7}
          fill="none"
          stroke={stroke}
          strokeOpacity={0.5}
          strokeWidth={3}
          strokeDasharray="3 5"
        />
      )}
      {/* An invisible larger hit area keeps small nodes tappable on a phone. */}
      <circle data-id={node.id} cx={node.x} cy={node.y} r={Math.max(r, 14)} fill="transparent" className="cursor-pointer" />
      <circle
        cx={node.x}
        cy={node.y}
        r={r}
        fill={fill}
        stroke={broken ? "#ff2d2d" : stroke}
        strokeWidth={broken ? 5 : owned ? 3 : 2}
        pointerEvents="none"
      />
    </g>
  )
}

function PreviewLayer({ path }: { path: NodeId[] }) {
  if (!path.length) return null
  return (
    <g pointerEvents="none">
      {path.map((id) => {
        const n = tree.nodes.get(id)!
        return (
          <circle
            key={id}
            cx={n.x}
            cy={n.y}
            r={RADIUS[n.kind] + 4}
            fill="none"
            stroke={PREVIEW}
            strokeWidth={2.5}
            strokeDasharray="4 3"
          />
        )
      })}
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
      stroke={PREVIEW}
      strokeWidth={3}
      pointerEvents="none"
    />
  )
}
