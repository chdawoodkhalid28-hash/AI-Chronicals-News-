export const ALLOWED_BULAND_TASK_TYPES = new Set(["database_health_check"]);
export const MAX_TASK_PAYLOAD_BYTES = 8192;

export function validateBulandTaskRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (!ALLOWED_BULAND_TASK_TYPES.has(body.taskType)) return null;
  const payload = body.payload === undefined ? {} : body.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  if (Buffer.byteLength(JSON.stringify(payload), "utf8") > MAX_TASK_PAYLOAD_BYTES) return null;
  const maxAttempts = body.maxAttempts === undefined ? 3 : Number(body.maxAttempts);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) return null;
  return { task_type: body.taskType, payload, max_attempts: maxAttempts };
}

export function publicBulandTask(task) {
  if (!task || typeof task !== "object") return null;
  return {
    id: task.id,
    task_type: task.task_type,
    status: task.status,
    attempts: task.attempts,
    max_attempts: task.max_attempts,
    available_at: task.available_at,
    created_at: task.created_at,
    updated_at: task.updated_at,
    finished_at: task.finished_at,
    last_error: task.last_error || null,
    result: task.result || null
  };
}
