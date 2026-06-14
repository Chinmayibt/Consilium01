import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DOCUMENT_TYPE_LABELS } from "@/lib/constants";
import { useDocuments } from "@/lib/api/hooks/useAnalytics";
import { FileText, Download, Eye, Search } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

export const Route = createFileRoute("/business/member/workspaces/$workspaceId/documents")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  const [query, setQuery] = useState("");
  const { data: allDocs = [], isLoading } = useDocuments(workspaceId);
  const docs = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return allDocs;
    return allDocs.filter((d) => d.title.toLowerCase().includes(q) || d.author.toLowerCase().includes(q));
  }, [query, allDocs]);

  return (
    <DashboardLayout role="member" workspaceId={workspaceId}>
      <PageHeader title="Documents" description="Shared specs, PRDs, and references." />
      <div className="mb-6 relative max-w-md">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Search documents…" value={query} onChange={(e) => setQuery(e.target.value)} className="rounded-xl pl-9" />
      </div>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading documents…</p>
      ) : docs.length === 0 ? (
        <Card className="glass-card p-12 text-center">
          <p className="text-muted-foreground">No documents match your search.</p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {docs.map((d) => (
            <Card key={d.id} className="glass-card hover-lift p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-primary"><FileText className="text-white" size={18} /></div>
                <Badge variant="outline" className="rounded-full text-[10px]">{DOCUMENT_TYPE_LABELS[d.type]}</Badge>
              </div>
              <h3 className="mt-3 font-semibold">{d.title}</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {d.author} · {d.size} · {formatDistanceToNow(d.updatedAt, { addSuffix: true })}
              </p>
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="outline" className="flex-1 rounded-xl" onClick={() => toast.info(`Preview: ${d.title}`)}>
                  <Eye size={14} /> Preview
                </Button>
                <Button size="sm" variant="ghost" className="rounded-xl" onClick={() => window.open(`/api/documents/${d.id}`, "_blank")}>
                  <Download size={14} />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
}
