import { Module } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { AllocationService } from './allocation.service';
import { AccountsController, InvoicesController, PaymentsController } from './finance.controllers';
import { InvoicesService } from './invoices.service';
import { LedgerService } from './ledger.service';
import { PaymentsService } from './payments.service';
import { ReconciliationService } from './reconciliation.service';

/**
 * Invoices, ledger, payments and adjustments live in one module because they share
 * transactions (docs/ARCHITECTURE.md §1: these stay together even if other parts split).
 */
@Module({
  controllers: [InvoicesController, PaymentsController, AccountsController],
  providers: [
    LedgerService,
    AllocationService,
    ReconciliationService,
    InvoicesService,
    PaymentsService,
    AccountsService,
  ],
  exports: [InvoicesService, LedgerService, ReconciliationService],
})
export class FinanceModule {}
