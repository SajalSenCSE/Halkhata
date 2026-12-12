import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequireShopPermission, ShopAccessGuard } from '../../shops/guards/shop-access.guard';
import { ReportsService } from '../services/reports.service';

@ApiTags('Reports')
@Controller('v1/shops/:shopId/reports')
@UseGuards(ShopAccessGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('dashboard')
  @RequireShopPermission('reports.read')
  dashboard() {
    return this.reports.dashboard();
  }
}
