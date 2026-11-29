import { api } from "@/libs/api";
import { Dataset, Paginated, ScorerWeights } from "@/types";

export interface DatasetListParams {
  searchQuery?: string;
  limit?: number;
  offset?: number;
}

export async function createDataset(formData: FormData) {
  const repsonse = await api.post("/api/dataset", formData, {
    headers: {
      "Content-Type": "multipart/form-data",
    },
  });
  return repsonse.data;
}

export async function getDatasets(
  params: DatasetListParams = {},
): Promise<Paginated<Dataset>> {
  const response = await api.get<Paginated<Dataset>>("/api/dataset", {
    params,
  });
  return response.data;
}

export async function updateDatasetScorerWeights(
  id: number,
  weights: ScorerWeights,
) {
  const response = await api.patch(`/api/dataset/${id}/scorer-weights`, weights);
  return response.data;
}

export async function downloadDataset(id: number) {
  const response = await api.get(`/api/dataset/${id}/download`);
  return response.data;
}

export async function deleteDataset(id: number) {
  const response = await api.delete(`/api/dataset/${id}`);
  return response.data;
}
