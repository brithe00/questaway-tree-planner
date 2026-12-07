import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatEffect, keystoneLines } from "@/lib/stats"
import type { TreeNode } from "@/lib/tree"

const KIND_LABEL = { small: "Small node", large: "Large node", keystone: "Keystone", blackhole: "Black hole" }

export function NodeCard({ node, owned, level }: { node: TreeNode; owned: boolean; level: number }) {
  const ks = keystoneLines(node)
  const lines = node.keystone ? ks.bonuses : node.effects.map((e) => formatEffect(e.stat, e.mode, e.value, level))
  return (
    <Card size="sm" className="w-72 bg-card/95 backdrop-blur">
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
        <p className="font-mono text-xs text-muted-foreground">#{node.id}</p>
      </CardContent>
    </Card>
  )
}
