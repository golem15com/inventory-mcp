/**
 * Thin proxy over the Inventory token API (/api/v1/inventory/*).
 *
 * The client makes NO auth/scope/ownership decision: it forwards the user's
 * `inv_` bearer unchanged as an `Authorization: Bearer` header over HTTPS and
 * lets the Inventory API's 403/404 be the real boundary. The token NEVER
 * appears in a URL.
 */
export type FetchImpl = (
  input: string,
  init: { method: string; headers: Record<string, string>; body?: string }
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export interface MeResponse {
  data: {
    scopes: string[];
    user_id: number;
    name: string;
  };
}

export class InventoryClient {
  private baseUrl: string;
  private token: string;
  private fetchImpl: FetchImpl;

  constructor(baseUrl: string, token: string, fetchImpl?: FetchImpl) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
    // Default to the global fetch; injectable for tests.
    this.fetchImpl = fetchImpl ?? (globalThis.fetch as unknown as FetchImpl);
  }

  private async request<T = unknown>(
    method: string,
    path: string,
    body?: Record<string, unknown>
  ): Promise<T> {
    // The token lives ONLY in the Authorization header — never in the URL.
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    const data = await response.json();

    if (!response.ok) {
      // Inventory error envelope: {error: string, errors?: {field: string[]}}
      const d = (data ?? {}) as { error?: string; errors?: Record<string, string[]> };
      let message = d.error || `HTTP ${response.status}`;
      if (d.errors) {
        message += ': ' + JSON.stringify(d.errors); // fold 422 field errors
      }
      throw new Error(message);
    }

    return data as T;
  }

  // --- token introspection (read) ---------------------------------------
  async me(): Promise<MeResponse> {
    return this.request<MeResponse>('GET', '/api/v1/inventory/me');
  }

  // --- areas -------------------------------------------------------------
  async listAreas() {
    return this.request('GET', '/api/v1/inventory/areas');
  }

  async getArea(id: number) {
    return this.request('GET', `/api/v1/inventory/areas/${id}`);
  }

  async createArea(data: Record<string, unknown>) {
    return this.request('POST', '/api/v1/inventory/areas', data);
  }

  async updateArea(id: number, data: Record<string, unknown>) {
    return this.request('PUT', `/api/v1/inventory/areas/${id}`, data);
  }

  async deleteArea(id: number) {
    return this.request('DELETE', `/api/v1/inventory/areas/${id}`);
  }

  // --- locations ---------------------------------------------------------
  async listLocations(areaId: number) {
    return this.request('GET', `/api/v1/inventory/areas/${areaId}/locations`);
  }

  async getLocation(id: number) {
    return this.request('GET', `/api/v1/inventory/locations/${id}`);
  }

  async createLocation(areaId: number, data: Record<string, unknown>) {
    return this.request('POST', `/api/v1/inventory/areas/${areaId}/locations`, data);
  }

  async updateLocation(id: number, data: Record<string, unknown>) {
    return this.request('PUT', `/api/v1/inventory/locations/${id}`, data);
  }

  async deleteLocation(id: number) {
    return this.request('DELETE', `/api/v1/inventory/locations/${id}`);
  }

  // --- items -------------------------------------------------------------
  async searchItems(params?: Record<string, string>) {
    const qs = params ? '?' + new URLSearchParams(params).toString() : '';
    return this.request('GET', `/api/v1/inventory/items/search${qs}`);
  }

  async listLocationItems(locationId: number) {
    return this.request('GET', `/api/v1/inventory/locations/${locationId}/items`);
  }

  async getItem(id: number) {
    return this.request('GET', `/api/v1/inventory/items/${id}`);
  }

  async createItem(locationId: number, data: Record<string, unknown>) {
    return this.request('POST', `/api/v1/inventory/locations/${locationId}/items`, data);
  }

  async updateItem(id: number, data: Record<string, unknown>) {
    return this.request('PUT', `/api/v1/inventory/items/${id}`, data);
  }

  async deleteItem(id: number) {
    return this.request('DELETE', `/api/v1/inventory/items/${id}`);
  }

  // --- taxonomy (create-only pools) -------------------------------------
  async listCategories() {
    return this.request('GET', '/api/v1/inventory/categories');
  }

  async createCategory(data: Record<string, unknown>) {
    return this.request('POST', '/api/v1/inventory/categories', data);
  }

  async listTags() {
    return this.request('GET', '/api/v1/inventory/tags');
  }

  async createTag(data: Record<string, unknown>) {
    return this.request('POST', '/api/v1/inventory/tags', data);
  }

  // --- AI photo-assist (Phase 7 recognize/bulk) -------------------------
  // recognize_photo passes text-friendly args (image_base64 + mime + area_id).
  // The recognize endpoint may need a base64/JSON input-adapter branch for the
  // remote transport (it is multipart today) — documented Phase 7 follow-up.
  async recognize(data: { image_base64: string; mime: string; area_id: number }) {
    return this.request('POST', '/api/v1/inventory/items/recognize', data);
  }

  async saveRecognized(locationId: number, items: Array<Record<string, unknown>>) {
    return this.request(
      'POST',
      `/api/v1/inventory/locations/${locationId}/items/bulk`,
      { items }
    );
  }
}
