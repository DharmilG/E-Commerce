import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import 'multer';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { ImportService } from './import.service.js';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Admin-only routes: a file upload creates a job, never processes rows inline. */
@Controller('import')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class ImportController {
  constructor(private readonly imports: ImportService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES } }))
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query('source') source = 'csv',
    @Query('stockMode') stockMode = 'replace',
  ): Promise<{ jobId: string }> {
    if (!file) throw new BadRequestException('A file is required');
    if (file.size > MAX_FILE_BYTES) throw new BadRequestException('File too large');
    if (source !== 'csv' && source !== 'json') {
      throw new BadRequestException('source must be csv or json');
    }
    if (stockMode !== 'replace' && stockMode !== 'add') {
      throw new BadRequestException('stockMode must be replace or add');
    }
    const looksJson = file.originalname.toLowerCase().endsWith('.json');
    const isJson = source === 'json';
    if (isJson !== looksJson) {
      throw new BadRequestException('File extension does not match source');
    }
    return this.imports.upload(file.buffer, source, stockMode);
  }

  @Get('jobs')
  list(@Query('page') page = '1', @Query('status') status?: string): Promise<unknown> {
    const number = Number(page);
    if (!Number.isInteger(number) || number < 1) {
      throw new BadRequestException('page must be a positive integer');
    }
    return this.imports.list(number, status);
  }

  @Get('jobs/:id')
  async find(@Param('id') id: string): Promise<unknown> {
    const found = await this.imports.find(id);
    if (!found) throw new NotFoundException('Import job not found');
    return found;
  }
}
