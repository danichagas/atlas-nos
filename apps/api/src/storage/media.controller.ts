import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequireCouple } from '../common/guards/couple-isolation.guard.js';
import { CreatePresignedUrlDto, PresignedUrlResponseDto } from './dto/presigned-url.dto.js';
import { StorageService } from './storage.service.js';

@ApiTags('Media')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Token ausente ou inválido' })
@RequireCouple()
@Controller('media')
export class MediaController {
  constructor(private readonly storageService: StorageService) {}

  @Post('presigned-url')
  @ApiOperation({
    summary: 'Gera uma Presigned PUT URL válida por 5 minutos para upload direto ao MinIO',
  })
  @ApiCreatedResponse({ type: PresignedUrlResponseDto })
  @ApiBadRequestResponse({ description: 'Formato ou MIME type não permitido (aceitos: jpeg, png, webp)' })
  createPresignedUrl(
    @CurrentUser('coupleId') coupleId: string,
    @Body() dto: CreatePresignedUrlDto,
  ): Promise<PresignedUrlResponseDto> {
    return this.storageService.createPresignedUploadUrl(coupleId, dto);
  }
}
