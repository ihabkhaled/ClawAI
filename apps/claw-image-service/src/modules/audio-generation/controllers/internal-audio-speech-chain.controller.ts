import { Controller, Get, UseGuards } from '@nestjs/common';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { AudioKind } from '../../../generated/prisma';
import { AudioSettingsService } from '../services/audio-settings.service';
import type { AudioSpeechChainWire } from '../types/audio-speech-chain.types';
import { speechChainWire } from '../utilities/audio-speech-chain.utility';

/**
 * The speech voice list `AUDIO_AUTO` walks, for chat-service "Read aloud" to use as its default
 * (one list, one admin screen). A separate controller, registered before `InternalAudioController`,
 * so `GET :id` there never swallows `speech-chain`.
 */
@Controller('internal/audio/speech-chain')
@UseGuards(ServiceTokenGuard)
export class InternalAudioSpeechChainController {
  constructor(private readonly settings: AudioSettingsService) {}

  @Public()
  @Get()
  speechChain(): AudioSpeechChainWire[] {
    return speechChainWire(this.settings.speechChain(), this.settings.timeoutMs(AudioKind.SPEECH));
  }
}
