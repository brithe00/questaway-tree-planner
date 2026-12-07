import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { formatEffect, keystoneLines } from "@/lib/stats"
import type { TreeNode } from "@/lib/tree"

const KIND_LABEL = { small: "Small node", large: "Large node", keystone: "Keystone", blackhole: "Black hole" }

export type NodeAction = { label: string; disabled: boolean; run: () => void }

type Props = {
  node: TreeNode
  owned: boolean
  level: number
  /** What a click does to this node, said as a sentence. */
  hint: string | null
  /** Shown as a button where there is no mouse click to do it (touch). */
  action: NodeAction | null
}

export function NodeCard({ node, owned, level, hint, action }: Props) {
  const ks = keystoneLines(node)
  const lines = node.keystone ? ks.bonuses : node.effects.map((e) => formatEffect(e.stat, e.mode, e.value, level))
  return (
    <Card size="sm" className="w-full bg-card/95 backdrop-blur sm:w-72">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span className="truncate">{node.name}</span>
          <Badge variant={owned ? "default" : "outline"}>{owned ? "Owned" : KIND_LABEL[node.kind]}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-1 text-sm">
        {lines.map((l) => (
          <p key={l}>{l}</p>
        ))}
        {ks.penalties.map((l) => (
          <p key={l} className="text-destructive">
            {l}
          </p>
        ))}
        {node.kind === "blackhole" && node.id !== 0 && (
          <p className="text-muted-foreground">Portal: once you own one black hole, every other one counts as adjacent.</p>
        )}
        {hint && <p className="text-xs text-amber-300">{hint}</p>}
      </CardContent>
      {action && (
        <CardFooter>
          <Button className="w-full" size="sm" disabled={action.disabled} onClick={action.run}>
            {action.label}
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}
