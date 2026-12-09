import React from "react";
import { AppShell } from "@/components/app-shell";
import { formatDualDate } from "@/lib/calendar/ethiopian";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { listUserOrganizations } from "@/modules/identity/organization";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const actor = await requireServerActorContext();
  const memberships = await listUserOrganizations(actor.userId);
  const dualDate = formatDualDate(new Date());

  const organizations = memberships.map((m) => ({
    id: m.organization.id,
    name: m.organization.name,
    roleName: m.role.name,
  }));

  return (
    <AppShell actor={actor} dualDate={dualDate} organizations={organizations}>
      {children}
    </AppShell>
  );
}
