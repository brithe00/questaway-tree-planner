import { Copy, Download, EllipsisVertical, FileJson, Plus, Trash2 } from "lucide-react"
import { useRef, useState } from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { Library, Profile, ProfileId } from "@/lib/library"

type Props = {
  library: Library
  active: Profile | null
  onSelect: (id: ProfileId) => void
  onNew: () => void
  onImport: (file: File) => void
  onDuplicate: (id: ProfileId) => void
  onExport: (profile: Profile) => void
  onRemove: (id: ProfileId) => void
}

export function ProfileBar({ library, active, onSelect, onNew, onImport, onDuplicate, onExport, onRemove }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [confirming, setConfirming] = useState(false)
  const heroes = (p: Profile) => `${p.heroes.length} héros`

  return (
    <div className="flex min-w-0 flex-1 items-center justify-end gap-1 sm:gap-2">
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onImport(file)
          e.target.value = ""
        }}
      />
      {active && (
        <Select value={active.id} onValueChange={onSelect}>
          <SelectTrigger className="min-w-0 flex-1 sm:max-w-64" aria-label="Profil">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {library.profiles.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                <span className="truncate">{p.name}</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">{heroes(p)}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Button variant="outline" onClick={onNew} aria-label="Nouveau profil">
        <Plus /> <span className="hidden sm:inline">Nouveau</span>
      </Button>
      <Button variant={active ? "outline" : "default"} onClick={() => fileInput.current?.click()} aria-label="Importer un JSON">
        <FileJson /> <span className="hidden sm:inline">Importer</span>
      </Button>
      {active && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Actions du profil">
              <EllipsisVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onDuplicate(active.id)}>
              <Copy /> Dupliquer
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onExport(active)}>
              <Download /> Exporter en JSON
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
              <Trash2 /> Supprimer
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer « {active?.name} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le profil disparaît de ce navigateur. Exporte-le en JSON d'abord si tu veux pouvoir le réimporter.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => active && onRemove(active.id)}>
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
