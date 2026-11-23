import { IsOptional, IsUUID } from 'class-validator';

export class CommitStockDto {
  @IsUUID()
  reservationId!: string;

  @IsOptional()
  @IsUUID()
  orderId?: string;
}
