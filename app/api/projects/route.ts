import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRouteUser } from "@/lib/auth-route";
import { projectSchema } from "@/lib/validators";
import { jsonWithCookies } from "@/lib/http";

export async function GET(request: NextRequest) {
  const response = NextResponse.next();
  const context = await requireRouteUser(request, response);

  if (!context) {
    return jsonWithCookies(response, { error: "Unauthorized" }, { status: 401 });
  }

  const organizationId = context.workspace.organization.id;
  const requestedOrganizationId = request.nextUrl.searchParams.get("organizationId")?.trim();
  if (requestedOrganizationId && requestedOrganizationId !== organizationId) {
    return jsonWithCookies(response, { error: "Organization not found in your workspace" }, { status: 403 });
  }

  const projects = await prisma.project.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" }
  });

  return jsonWithCookies(response, { projects });
}

export async function POST(request: NextRequest) {
  const response = NextResponse.next();
  const context = await requireRouteUser(request, response);

  if (!context) {
    return jsonWithCookies(response, { error: "Unauthorized" }, { status: 401 });
  }

  const workspace = context.workspace;
  if (
    workspace.profile.id !== context.profile.id ||
    workspace.membership.userId !== context.profile.id ||
    workspace.membership.organizationId !== workspace.organization.id
  ) {
    return jsonWithCookies(response, { error: "A valid organization workspace is required" }, { status: 403 });
  }

  if (workspace.membership.status !== "ACTIVE") {
    return jsonWithCookies(
      response,
      { error: "An active organization membership is required to create projects" },
      { status: 403 }
    );
  }

  if (workspace.membership.role !== "OWNER" && workspace.membership.role !== "MANAGER") {
    return jsonWithCookies(
      response,
      { error: "Only workspace owners and administrators can create projects" },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonWithCookies(response, { error: "Invalid JSON payload" }, { status: 400 });
  }
  const parsed = projectSchema.safeParse(body);

  if (!parsed.success) {
    return jsonWithCookies(response, { error: "Invalid payload", issues: parsed.error.flatten() }, { status: 400 });
  }

  const organizationId = workspace.organization.id;
  if (parsed.data.organizationId && parsed.data.organizationId !== organizationId) {
    return jsonWithCookies(
      response,
      { error: "Projects can only be created in your active workspace" },
      { status: 403 }
    );
  }

  if (parsed.data.teamId) {
    const team = await prisma.team.findFirst({
      where: {
        id: parsed.data.teamId,
        organizationId
      },
      select: { id: true }
    });

    if (!team) {
      return jsonWithCookies(response, { error: "Selected team was not found in your workspace" }, { status: 400 });
    }
  }

  const project = await prisma.project.create({
    data: {
      organizationId,
      teamId: parsed.data.teamId,
      name: parsed.data.name,
      description: parsed.data.description,
      status: parsed.data.status
    },
    include: { team: { select: { id: true, name: true } } }
  });

  return jsonWithCookies(response, { project }, { status: 201 });
}
