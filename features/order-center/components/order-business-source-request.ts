export class OrderSourceError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export async function orderPricingRequest<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    credentials: "include",
    cache: "no-store",
    redirect: "error",
    ...(body && {
      headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
      body: JSON.stringify(body),
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new OrderSourceError(response.status, data.error?.code ?? "request_failed");
  return data;
}
