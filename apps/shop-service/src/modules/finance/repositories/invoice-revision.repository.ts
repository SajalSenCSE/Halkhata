import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { InvoiceRevision } from '../schemas/invoice-revision.schema';

export type InvoiceRevisionRecord = InvoiceRevision & { _id: Types.ObjectId };

@Injectable()
export class InvoiceRevisionRepository {
  constructor(@InjectModel(InvoiceRevision.name) private readonly model: Model<InvoiceRevision>) {}

  async create(session: ClientSession, data: Partial<InvoiceRevision>): Promise<void> {
    await this.model.create([data], { session });
  }

  listForInvoice(shopId: Types.ObjectId, invoiceId: Types.ObjectId): Promise<InvoiceRevisionRecord[]> {
    return this.model.find({ shopId, invoiceId }).sort({ revision: -1 }).lean<InvoiceRevisionRecord[]>().exec();
  }
}
