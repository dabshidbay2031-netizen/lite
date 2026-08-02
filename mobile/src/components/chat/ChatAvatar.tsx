import React from 'react';
import { Avatar } from '@/ui';

/**
 * A chat participant's picture.
 *
 * `ChatUser.avatar` is a single column that holds EITHER an emoji or an uploaded
 * photo URL (the web app's StoreAvatar makes the same split). Handing a URL to
 * the kit's `emoji` prop renders the raw link as text, so the discrimination has
 * to happen once, here, rather than at every call site.
 */
export function ChatAvatar({
  value,
  name,
  size = 48,
  verified,
}: {
  value?: string | null;
  name?: string | null;
  size?: number;
  verified?: boolean;
}) {
  const isUrl = !!value && /^(https?:)?\/\//i.test(value.trim());

  return (
    <Avatar
      uri={isUrl ? value : null}
      emoji={isUrl ? null : value}
      name={name}
      size={size}
      verified={verified}
    />
  );
}

export default ChatAvatar;
