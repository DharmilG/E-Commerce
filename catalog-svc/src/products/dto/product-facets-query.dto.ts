import { IsOptional, IsUUID } from 'class-validator';

export class ProductFacetsQueryDto {
  @IsOptional()
  @IsUUID('all')
  categoryId?: string;

  @IsOptional()
  @IsUUID('all')
  brandId?: string;
}
