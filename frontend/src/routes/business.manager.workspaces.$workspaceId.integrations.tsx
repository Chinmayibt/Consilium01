import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Github, Slack, Copy, CheckCircle2, Webhook } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/business/manager/workspaces/$workspaceId/integrations")({ component: Page });

function Page() {
  const { workspaceId } = Route.useParams();
  const webhook = `https://api.consilium.ai/webhooks/${workspaceId}`;
  return (
    <DashboardLayout role="manager" workspaceId={workspaceId}>
      <PageHeader title="Integrations" description="Connect Consilium to where your team already works." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="glass-card p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-foreground text-background"><Github size={22} /></div>
            <div className="flex-1">
              <div className="flex items-center gap-2"><h3 className="font-semibold">GitHub</h3><Badge className="bg-success/15 text-success border-success/30 gap-1"><CheckCircle2 size={11} /> Connected</Badge></div>
              <p className="mt-1 text-sm text-muted-foreground">Sync issues, PRs, and CI status with your tasks.</p>
            </div>
          </div>
          <div className="mt-4 space-y-3">
            <div className="space-y-1.5">
              <Label>Repository</Label>
              <Select defaultValue="consilium/web">
                <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="consilium/web">consilium/web</SelectItem><SelectItem value="consilium/agent">consilium/agent</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border/60 p-3">
              <div><Label>Auto-sync issues</Label><p className="text-xs text-muted-foreground">Create GitHub issues from extracted tasks.</p></div>
              <Switch defaultChecked />
            </div>
            <Button variant="outline" className="rounded-xl">Disconnect</Button>
          </div>
        </Card>

        <Card className="glass-card p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted"><Slack size={22} /></div>
            <div className="flex-1">
              <h3 className="font-semibold">Slack</h3>
              <p className="mt-1 text-sm text-muted-foreground">Post meeting summaries and risks to a channel.</p>
            </div>
          </div>
          <Button className="mt-4 gradient-primary rounded-xl">Connect Slack</Button>
        </Card>

        <Card className="lg:col-span-2 glass-card p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent"><Webhook size={22} /></div>
            <div className="flex-1">
              <h3 className="font-semibold">Webhook endpoint</h3>
              <p className="mt-1 text-sm text-muted-foreground">Point external services here. We'll sign every payload.</p>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <Input value={webhook} readOnly className="font-mono text-xs rounded-xl" />
            <Button variant="outline" className="rounded-xl" onClick={() => { navigator.clipboard.writeText(webhook); toast.success("Copied"); }}><Copy size={14} /></Button>
          </div>
          <div className="mt-4 rounded-xl border border-border/60 p-3 text-xs">
            <div className="font-semibold">Last event</div>
            <div className="mt-1 text-muted-foreground">pull_request.opened — 12 min ago — 200 OK</div>
          </div>
        </Card>
      </div>
    </DashboardLayout>
  );
}
