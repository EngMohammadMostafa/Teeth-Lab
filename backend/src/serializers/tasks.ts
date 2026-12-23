import { asc, eq, inArray } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { orders, taskAssignments, taskFiles, taskProgress, tasks, technicians, users } from '../db/schema.js';
import { itemsByOrder, summarizeItems } from './orders.js';

const technicianNames = async (db: DB, ids: number[]) => {
  if (!ids.length) return new Map<number, string>();
  const rows = await db
    .select({ id: technicians.id, name: users.fullName })
    .from(technicians)
    .innerJoin(users, eq(users.id, technicians.userId))
    .where(inArray(technicians.id, ids));
  return new Map(rows.map((r) => [r.id, r.name]));
};

export const taskFileDto = (f: typeof taskFiles.$inferSelect, technicianName: string) => ({
  taskFileId: f.id,
  taskId: f.taskId,
  orderId: f.orderId,
  technicianId: f.technicianId,
  technicianName,
  fileName: f.fileName,
  fileType: f.fileType,
  fileSize: f.fileSize,
  downloadUrl: `/api/v1/task-files/${f.id}/download`,
  uploadedAt: f.uploadedAt,
});

export async function taskFileDtos(db: DB, taskId: number) {
  const rows = await db.select().from(taskFiles).where(eq(taskFiles.taskId, taskId)).orderBy(asc(taskFiles.id));
  const names = await technicianNames(db, rows.map((r) => r.technicianId));
  return rows.map((f) => taskFileDto(f, names.get(f.technicianId) ?? ''));
}

/** Batch builder for Task including history; preserves the order of `taskIds`. */
export async function taskDtos(db: DB, taskIds: number[]) {
  if (!taskIds.length) return [];
  const rows = await db
    .select({ task: tasks, caseId: orders.caseId })
    .from(tasks)
    .innerJoin(orders, eq(orders.id, tasks.orderId))
    .where(inArray(tasks.id, taskIds));
  const progress = await db.select().from(taskProgress).where(inArray(taskProgress.taskId, taskIds)).orderBy(asc(taskProgress.id));
  const files = await db.select().from(taskFiles).where(inArray(taskFiles.taskId, taskIds)).orderBy(asc(taskFiles.id));
  const assignments = await db
    .select()
    .from(taskAssignments)
    .where(inArray(taskAssignments.taskId, taskIds))
    .orderBy(asc(taskAssignments.id));
  const names = await technicianNames(db, [
    ...new Set([
      ...rows.flatMap((r) => (r.task.currentTechnicianId ? [r.task.currentTechnicianId] : [])),
      ...progress.map((p) => p.technicianId),
      ...files.map((f) => f.technicianId),
      ...assignments.map((a) => a.technicianId),
    ]),
  ]);
  const items = await itemsByOrder(db, [...new Set(rows.map((r) => r.task.orderId))]);
  const byId = new Map(rows.map((r) => [r.task.id, r]));
  return taskIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { task } = row;
    return [{
      taskId: task.id,
      orderId: task.orderId,
      caseId: row.caseId,
      title: task.title,
      description: task.description,
      prosthesisSummary: summarizeItems(items.get(task.orderId) ?? []),
      priority: task.priority,
      dueDate: task.dueDate,
      taskStatus: task.status,
      currentProductionStage: task.currentStage,
      currentTechnicianId: task.currentTechnicianId,
      currentTechnicianName: task.currentTechnicianId ? (names.get(task.currentTechnicianId) ?? null) : null,
      assignedAt: task.assignedAt,
      startedAt: task.startedAt,
      completedAt: task.completedAt,
      progressHistory: progress.filter((p) => p.taskId === id).map((p) => ({
        progressId: p.id,
        taskId: p.taskId,
        technicianId: p.technicianId,
        technicianName: names.get(p.technicianId) ?? '',
        previousStage: p.previousStage,
        newStage: p.newStage,
        notes: p.notes,
        updatedAt: p.updatedAt,
      })),
      designFiles: files.filter((f) => f.taskId === id).map((f) => taskFileDto(f, names.get(f.technicianId) ?? '')),
      assignmentHistory: assignments.filter((a) => a.taskId === id).map((a) => ({
        assignmentId: a.id,
        taskId: a.taskId,
        technicianId: a.technicianId,
        technicianName: names.get(a.technicianId) ?? '',
        assignedByUserId: a.assignedByUserId,
        isCurrent: a.isCurrent,
        assignedAt: a.assignedAt,
      })),
    }];
  });
}

export const taskDto = async (db: DB, taskId: number) => (await taskDtos(db, [taskId]))[0]!;
