import { Service } from 'typedi';
import { dataSource } from '../../dataSource';
import { MemberAssociation } from '../../models/member-association.model';

@Service()
export class MemberAssociationRepository {
  async getAll(): Promise<MemberAssociation[]> {
    return dataSource.getRepository(MemberAssociation).find();
  }
}
