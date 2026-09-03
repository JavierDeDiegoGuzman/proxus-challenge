import { useState } from "react";
import { ArtifactWorkspace } from "./components/ArtifactWorkspace.tsx";
import { Chat } from "./components/Chat.tsx";
import { MaterialManager } from "./components/MaterialManager.tsx";
import { MaterialViewer } from "./components/MaterialViewer.tsx";
import { Sidebar } from "./components/Sidebar.tsx";

export function App() {
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);
  const [selectedMaterialId, setSelectedMaterialId] = useState<string | null>(null);
  const [showMaterialManager, setShowMaterialManager] = useState(false);

  const handleSelectArtifact = (id: string) => {
    setSelectedArtifactId(id);
    setSelectedMaterialId(null);
    setShowMaterialManager(false);
  };

  const handleSelectMaterial = (id: string) => {
    setSelectedMaterialId(id);
    setSelectedArtifactId(null);
    setShowMaterialManager(false);
  };

  const handleOpenChat = () => {
    setSelectedArtifactId(null);
    setSelectedMaterialId(null);
    setShowMaterialManager(false);
  };

  const handleOpenMaterialManager = () => {
    setShowMaterialManager(true);
    setSelectedArtifactId(null);
    setSelectedMaterialId(null);
  };

  const handleArtifactDeleted = (deletedId: string) => {
    setSelectedArtifactId((current) => (current === deletedId ? null : current));
  };

  const hasViewer = selectedMaterialId !== null || selectedArtifactId !== null || showMaterialManager;

  return (
    <div className="grid h-screen min-h-screen grid-cols-[340px_minmax(0,1fr)] overflow-hidden bg-slate-950 text-slate-100">
      <Sidebar
        selectedArtifactId={selectedArtifactId}
        selectedMaterialId={selectedMaterialId}
        onSelectArtifact={handleSelectArtifact}
        onSelectMaterial={handleSelectMaterial}
        onOpenChat={handleOpenChat}
        onOpenMaterialManager={handleOpenMaterialManager}
        onArtifactDeleted={handleArtifactDeleted}
      />
      {showMaterialManager && (
        <MaterialManager
          onSelectMaterial={handleSelectMaterial}
        />
      )}
      {selectedMaterialId !== null && <MaterialViewer materialId={selectedMaterialId} />}
      {selectedArtifactId !== null && <ArtifactWorkspace artifactId={selectedArtifactId} />}
      <div className={hasViewer ? "hidden" : "contents"}>
        <Chat />
      </div>
    </div>
  );
}
