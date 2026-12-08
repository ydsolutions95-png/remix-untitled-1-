export * from './types';
export * from './utils';
export * from './parity';
export { FirestoreErpRepository, firestoreErpRepository } from './firestoreRepository';
export { InMemoryErpRepository } from './memoryRepository';
export {
  ApiErpRepository,
  apiErpRepository,
  getApiAuthToken,
  setApiAuthToken,
  setApiRepositoryOrgScope,
} from './apiRepository';

import { firestoreErpRepository } from './firestoreRepository';
import { ErpDataRepository } from './types';

let activeRepository: ErpDataRepository = firestoreErpRepository;

export function getActiveRepository(): ErpDataRepository {
  return activeRepository;
}

export function setActiveRepository(repo: ErpDataRepository): void {
  activeRepository = repo;
}
