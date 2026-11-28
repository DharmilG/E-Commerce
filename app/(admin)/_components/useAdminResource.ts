"use client";

import { useCallback, useEffect, useState } from "react";
import type { ZodType } from "zod";
import { bff } from "@/lib/http/browser";
import type { ServiceResult } from "@/lib/http/result";
import {
  describeFailure,
  IDLE_SAVE,
  phaseForResult,
  type SaveState,
  type ResourceState,
} from "@/lib/ui/resource";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface UseResourceOptions<T> {
  path: string;
  schema: ZodType<T>;
  isEmpty: (data: T) => boolean;
  /** Mutation result validation is usually opaque; callers may pass one. */
  writeSchema?: ZodType<unknown>;
}

export interface AdminResource<T> {
  state: ResourceState<T>;
  save: SaveState;
  reload: () => Promise<void>;
  mutate: (
    method: Method,
    path: string,
    body?: unknown,
    options?: { silent?: boolean },
  ) => Promise<ServiceResult<unknown>>;
  clearSave: () => void;
  setValidationErrors: (errors: Record<string, string>) => void;
}

async function fetchResource<T>(
  path: string,
  schema: ZodType<T>,
  isEmpty: (data: T) => boolean,
): Promise<ResourceState<T>> {
  const result = await bff(path, { schema });
  return phaseForResult(result, isEmpty);
}

export function useAdminResource<T>(options: UseResourceOptions<T>): AdminResource<T> {
  const { path, schema, isEmpty, writeSchema } = options;
  const [state, setState] = useState<ResourceState<T>>({ phase: "loading", data: null, message: "" });
  const [save, setSave] = useState<SaveState>({ ...IDLE_SAVE });

  // The mount effect subscribes to the request and settles in a callback;
  // explicit re-loads set `loading` from an event handler instead.
  const load = useCallback(async () => {
    setState(await fetchResource(path, schema, isEmpty));
  }, [path, schema, isEmpty]);

  useEffect(() => {
    let active = true;
    void fetchResource(path, schema, isEmpty).then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, [path, schema, isEmpty]);

  const mutate = useCallback(async (
    method: Method,
    target: string,
    body?: unknown,
    mutationOptions: { silent?: boolean } = {},
  ): Promise<ServiceResult<unknown>> => {
    const silent = mutationOptions.silent === true;
    if (!silent) setSave({ phase: "saving", message: "", errors: {} });
    const result = await bff(target, { method, body, schema: writeSchema });
    if (!silent) {
      if (result.ok) {
        setSave({ phase: "success", message: "Saved", errors: {} });
      } else {
        setSave({ phase: "error", message: describeFailure(result), errors: {} });
      }
    }
    return result;
  }, [writeSchema]);

  const reload = useCallback(async () => {
    setState({ phase: "loading", data: null, message: "" });
    await load();
  }, [load]);

  const clearSave = useCallback(() => setSave({ ...IDLE_SAVE }), []);
  const setValidationErrors = useCallback((errors: Record<string, string>) => {
    setSave({ phase: "error", message: "Fix the highlighted fields and try again.", errors });
  }, []);

  return { state, save, reload, mutate, clearSave, setValidationErrors };
}
