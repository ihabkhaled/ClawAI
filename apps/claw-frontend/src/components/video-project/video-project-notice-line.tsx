import type { VideoProjectNotice } from '@/enums/video-project.enum';
import { useTranslation } from '@/lib/i18n';

export function VideoProjectNoticeLine({
  notice,
}: {
  notice: VideoProjectNotice;
}): React.ReactElement {
  const { t } = useTranslation();
  return (
    <p
      role="status"
      className="text-muted-foreground text-xs break-words"
      data-testid="video-project-notice"
    >
      {t(`videoProject.notices.${notice}`)}
    </p>
  );
}
