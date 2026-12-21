import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRouteUser } from "@/lib/auth-route";
import { jsonWithCookies } from "@/lib/http";
import { z } from "zod";

const projectUpdateSchema = z.object({
  teamId: z.string().nullable().optional(),
  name: z.string().trim().min(2).optional(),
  status: z.enum(["PLANNED", "ACTIVE", "ON_HOLD", "COMPLETED"]).optional()
}).refine((value) => Object.keys(value).length > 0, {
  message: "Provide at least one project field to update"
});

type Params = {
  params: Promise<{ projectId: string }>;
};

export async function PATCH(request: NextRequest, { params }: Params) {
  const response = NextResponse.next();
  const context = await requireRouteUser(request, response);

  if (!context) {
    return jsonWithCookies(response, { error: "Unauthorized" }, { status: 401 });
  }
  const { projectId } = await params;
  const body = await request.json();
  const parsed = projectUpdateSchema.safeParse(body);

  if (!parsed.success) {
    return jsonWithCookies(response, { error: "Invalid payload", issues: parsed.error.flatten() }, { status: 400 });
  }

  const workspace = context.workspace;
  if (workspace.membership.userId !== context.profile.id || workspace.membership.status !== "ACTIVE") {
    return jsonWithCookies(response, { error: "An active organization membership is required" }, { status: 403 });
  }

  if (workspace.membership.role !== "OWNER" && workspace.membership.role !== "MANAGER") {
    return jsonWithCookies(response, { error: "Only workspace owners and administrators can update projects" }, { status: 403 });
  }

  const existingProject = await prisma.project.findFirst({
    where: {
      id: projectId,
      organizationId: workspace.organization.id
    }
  });

  if (!existingProject) {
    return jsonWithCookies(response, { error: "Project not found" }, { status: 404 });
  }

  if (parsed.data.teamId) {
    const team = await prisma.team.findFirst({
      where: {
        id: parsed.data.teamId,
        organizationId: workspace.organization.id
      },
      select: { id: true }
    });

    if (!team) {
      return jsonWithCookies(response, { error: "Selected team was not found in your workspace" }, { status: 400 });
    }
  }

  const updatedProject = await prisma.project.update({
    where: { id: projectId },
    data: parsed.data,
    include: { team: { select: { id: true, name: true } } }
  });

  return jsonWithCookies(response, { project: updatedProject });
}
