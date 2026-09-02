import { useState } from "react";
import { ArtifactWorkspace } from "./components/ArtifactWorkspace.tsx";
import { Chat } from "./components/Chat.tsx";
import { MaterialViewer } from "./components/MaterialViewer.tsx";
import { Sidebar } from "./components/Sidebar.tsx";

export function App() {
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);
  const [selectedMaterialId, setSelectedMaterialId] = useState<string | null>(null);

  const handleSelectArtifact = (id: string) => {
    setSelectedArtifactId(id);
    setSelectedMaterialId(null);
  };

  const handleSelectMaterial = (id: string) => {
    setSelectedMaterialId(id);
    setSelectedArtifactId(null);
  };

  const handleOpenChat = () => {
    setSelectedArtifactId(null);
    setSelectedMaterialId(null);
  };

  const handleArtifactDeleted = (deletedId: string) => {
    setSelectedArtifactId((current) => (current === deletedId ? null : current));
  };

  const hasViewer = selectedMaterialId !== null || selectedArtifactId !== null;

  return (
    <div className="grid h-screen min-h-screen grid-cols-[340px_minmax(0,1fr)] overflow-hidden bg-slate-950 text-slate-100">
      <Sidebar
        selectedArtifactId={selectedArtifactId}
        selectedMaterialId={selectedMaterialId}
        onSelectArtifact={handleSelectArtifact}
        onSelectMaterial={handleSelectMaterial}
        onOpenChat={handleOpenChat}
        onArtifactDeleted={handleArtifactDeleted}
      />
      {selectedMaterialId !== null && <MaterialViewer materialId={selectedMaterialId} />}
      {selectedArtifactId !== null && <ArtifactWorkspace artifactId={selectedArtifactId} />}
      <div className={hasViewer ? "hidden" : "contents"}>
        <Chat />
      </div>
    </div>
  );
}
