/** Safe browser contract. Catalog membership is always decided by the server. */
export type PresenterCatalogItem = { id: string; name: string; imageUrl: string; private: boolean };
export type PresenterCatalogResponse = { publicLimit: number; publicCount: number; presenters: PresenterCatalogItem[]; uploadsAllowed: boolean };
