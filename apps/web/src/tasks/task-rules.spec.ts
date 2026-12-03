import { afterEach, describe, expect, it, vi } from "vitest";
import { groupByStatus, isOverdue, localToday } from "./task-rules";
import type { Task } from "./use-tasks";

// Every field a Task needs, overridable per test - so each test states only the
// fields it is about.
const task = (overrides: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "Task",
  description: null,
  status: "TODO",
  priority: "MEDIUM",
  dueDate: null,
  createdAt: "2026-10-01T09:00:00.000Z",
  updatedAt: "2026-10-01T09:00:00.000Z",
  ...overrides,
});

describe("groupByStatus", () => {
  it("puts each task in its status column, keeping order", () => {
    const a = task({ id: "a", status: "TODO" });
    const b = task({ id: "b", status: "DONE" });
    const c = task({ id: "c", status: "TODO" });

    expect(groupByStatus([a, b, c])).toEqual({
      TODO: [a, c],
      IN_PROGRESS: [],
      DONE: [b],
    });
  });

  it("returns all three columns even when empty", () => {
    expect(groupByStatus([])).toEqual({ TODO: [], IN_PROGRESS: [], DONE: [] });
  });
});

describe("isOverdue", () => {
  const today = "2026-10-17";

  it("is overdue when due before today", () => {
    expect(
      isOverdue(task({ dueDate: "2026-10-16T00:00:00.000Z" }), today),
    ).toBe(true);
  });

  it("is not overdue when due today", () => {
    expect(
      isOverdue(task({ dueDate: "2026-10-17T00:00:00.000Z" }), today),
    ).toBe(false);
  });

  it("is never overdue without a due date", () => {
    expect(isOverdue(task({ dueDate: null }), today)).toBe(false);
  });

  it("is never overdue once done, however late", () => {
    expect(
      isOverdue(
        task({ status: "DONE", dueDate: "2026-01-01T00:00:00.000Z" }),
        today,
      ),
    ).toBe(false);
  });
});

describe("localToday", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // The clock is fixed, so the test means the same thing whenever it runs.
  it("formats the local date as YYYY-MM-DD, zero-padded", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 5, 9, 30)); // 5 March, local time
    expect(localToday()).toBe("2026-03-06");
  });
});
