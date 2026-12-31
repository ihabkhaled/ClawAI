import { AuthEmailKind } from '../../enums/auth-email-kind.enum';
import type { AuthEmailDictionary } from '../types/auth-email-copy.type';

// English is the source of truth for auth email copy: every other locale in
// this folder is a translation of exactly these strings, and the shared
// AuthEmailDictionary type is what forces them to stay in step.
export const EN_AUTH_EMAIL_DICTIONARY: AuthEmailDictionary = {
  chrome: {
    greeting: 'Hello {value},',
    greetingFallback: 'Hello,',
    signOff: 'Kind regards,',
    teamName: 'The ClawAI Team',
    footerNote:
      'This is an automated message about your ClawAI account. Please do not reply to it — replies to this address are not read.',
    linkLabel: 'Open this link',
    rightsReserved: 'All rights reserved.',
  },
  emails: {
    [AuthEmailKind.VERIFICATION]: {
      subject: 'Confirm your email address to activate your ClawAI account',
      preheader: 'One step left: confirm your address and your account is ready.',
      heading: 'Confirm your email address',
      intro:
        'Thank you for creating a ClawAI account. To protect your account we need to confirm that this address belongs to you.',
      bodyLines: [
        'Your account has been created but is not active yet. Until this address is confirmed you will not be able to sign in.',
        'Select the button below to confirm your address and finish setting up your account.',
      ],
      actionLabel: 'Confirm my email address',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: 'For security, this confirmation link expires in {expiry}.',
      securityNote:
        'If you did not create a ClawAI account, you can safely ignore this message — no account will be activated without this confirmation.',
    },
    [AuthEmailKind.PASSWORD_RESET]: {
      subject: 'Reset your ClawAI password',
      preheader: 'Use the secure link inside to choose a new password.',
      heading: 'Reset your password',
      intro:
        'We received a request to reset the password for the ClawAI account linked to this address.',
      bodyLines: [
        'Select the button below to choose a new password. Your current password stays active until you do.',
        'For your security, signing in again on your other devices may be required after the change.',
      ],
      actionLabel: 'Choose a new password',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: 'For security, this reset link expires in {expiry} and can be used only once.',
      securityNote:
        'If you did not request a password reset, no action is needed — your password has not been changed. If this keeps happening, please contact our support team.',
    },
    [AuthEmailKind.TEMPORARY_PASSWORD]: {
      subject: 'A temporary password has been issued for your ClawAI account',
      preheader: 'Sign in with the temporary password and set a new one straight away.',
      heading: 'Your temporary password',
      intro:
        'An administrator has issued a temporary password for your ClawAI account. Your previous password no longer works.',
      bodyLines: [
        'Your temporary password is: {value}',
        'Sign in with it and you will be asked to choose a new password immediately. Do not share this password with anyone.',
      ],
      actionLabel: 'Sign in to ClawAI',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: 'Please sign in and change this password as soon as you can.',
      securityNote:
        'If you were not expecting this, contact our support team right away — someone with administrator access has changed your sign-in details.',
    },
    [AuthEmailKind.EMAIL_CHANGE_OTP]: {
      subject: 'Your verification code for changing your ClawAI email address',
      preheader: 'Enter this code to confirm the change of address on your account.',
      heading: 'Confirm this change of address',
      intro:
        'A request was made to change the email address on your ClawAI account to {value}. To continue, confirm it from your current address.',
      bodyLines: ['Enter this verification code in the browser window where you began the change.'],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: 'This code expires in {expiry}. Never share it with anyone, including our staff.',
      securityNote:
        'If you did not request this change, do not enter the code. Change your password immediately and contact our support team — someone may have access to your account.',
    },
    [AuthEmailKind.EMAIL_CHANGE_CONFIRM]: {
      subject: 'Confirm your new ClawAI email address',
      preheader: 'Confirm this address to finish moving your account to it.',
      heading: 'Confirm your new address',
      intro:
        'This address was given as the new email address for a ClawAI account. One last confirmation finishes the change.',
      bodyLines: [
        'Once confirmed, this address becomes the address you sign in with and the address we send account messages to.',
      ],
      actionLabel: 'Confirm this address',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: 'For security, this confirmation link expires in {expiry}.',
      securityNote:
        'If you were not expecting this, ignore this message. The change cannot complete without this confirmation.',
    },
    [AuthEmailKind.EMAIL_CHANGE_COMPLETED]: {
      subject: 'The email address on your ClawAI account was changed',
      preheader: 'A confirmation that the address on your account has changed.',
      heading: 'Your email address was changed',
      intro:
        'The email address used to sign in to your ClawAI account has been changed. This message is going to your previous address so you have a record of it.',
      bodyLines: [
        'Account messages will now be sent to the new address, and sign-in uses it from now on.',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: null,
      securityNote:
        'If you did not make this change, contact our support team immediately — someone else may have access to your account.',
    },
    [AuthEmailKind.THREAD_READY_FOR_REVIEW]: {
      subject: 'Your Thread draft is ready for your review',
      preheader: 'Read it, then approve it to publish or ask for changes.',
      heading: 'Your Thread is ready for review',
      intro:
        'The authors, the Judge and the Critic have finished your Thread. It is saved privately and nothing is public yet.',
      bodyLines: [
        'Open it to read the draft and its sources. It is published only when you approve it.',
      ],
      actionLabel: 'Review my Thread',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you started a Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_PUBLISHED]: {
      subject: 'Your Thread is now public',
      preheader: 'Readers can open it now.',
      heading: 'Your Thread is live',
      intro: '“{value}” is now published on ClawAI. Anyone with the link can read it.',
      bodyLines: [
        'You can share it, see how many people read it, or unpublish it at any time from your Threads page.',
      ],
      actionLabel: 'Open my Thread',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you started a Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_FAILED]: {
      subject: 'Your Thread could not be finished',
      preheader: 'The spend reserved for it was released. You can try again.',
      heading: 'Your Thread could not be finished',
      intro:
        'Something went wrong while your Thread was being written, and it could not be completed.',
      bodyLines: [
        'The spend reserved for it was released, and our team has been told. You can start it again from your Threads page.',
      ],
      actionLabel: 'Go to my Threads',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you started a Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_COMMENTED]: {
      subject: 'New comment on your Thread',
      preheader: 'Someone joined the discussion.',
      heading: 'New comment on your Thread',
      intro: 'Someone commented on “{value}”.',
      bodyLines: ['Open the Thread to read it and join the conversation.'],
      actionLabel: 'Open the Thread',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you took part in this Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_COMMENT_REPLIED]: {
      subject: 'Someone replied to your comment',
      preheader: 'Open the conversation to read the reply.',
      heading: 'Someone replied to your comment',
      intro: 'A reply was added to your comment on “{value}”.',
      bodyLines: ['Open the Thread to read it and join the conversation.'],
      actionLabel: 'Open the Thread',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you took part in this Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_MENTIONED]: {
      subject: 'You were mentioned in a comment',
      preheader: 'Someone tagged you in a discussion.',
      heading: 'You were mentioned in a comment',
      intro: 'You were mentioned in a comment on “{value}”.',
      bodyLines: ['Open the Thread to read it and join the conversation.'],
      actionLabel: 'Open the Thread',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you took part in this Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_REACTED]: {
      subject: 'Your Thread got a reaction',
      preheader: 'A reader reacted to your Thread.',
      heading: 'Your Thread got a reaction',
      intro: 'A reader reacted to “{value}”.',
      bodyLines: ['Open the Thread to read it and join the conversation.'],
      actionLabel: 'Open the Thread',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you took part in this Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_COMMENT_REACTED]: {
      subject: 'Someone liked your comment',
      preheader: 'Your comment is being appreciated.',
      heading: 'Someone liked your comment',
      intro: 'Your comment on “{value}” received a like.',
      bodyLines: ['Open the Thread to read it and join the conversation.'],
      actionLabel: 'Open the Thread',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you took part in this Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_CHANGE_REQUESTED]: {
      subject: 'A change was suggested for your Thread',
      preheader: 'Review the suggestion and accept or decline it.',
      heading: 'A change was suggested for your Thread',
      intro: 'A reader suggested a change to “{value}”.',
      bodyLines: ['Open the Thread to read it and join the conversation.'],
      actionLabel: 'Open the Thread',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you took part in this Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_CHANGE_ACCEPTED]: {
      subject: 'Your suggestion was accepted',
      preheader: 'The owner will apply it to the Thread.',
      heading: 'Your suggestion was accepted',
      intro: 'The owner of “{value}” accepted the change you suggested.',
      bodyLines: ['We will tell you when the Thread is updated.'],
      actionLabel: 'See my suggestions',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you took part in this Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_CHANGE_APPLIED]: {
      subject: 'Your suggestion is now in the Thread',
      preheader: 'The Thread was updated with your idea.',
      heading: 'Your suggestion was applied',
      intro: '“{value}” was updated with the change you suggested.',
      bodyLines: ['Thank you for helping to improve it. You are credited on the Thread page.'],
      actionLabel: 'Open the Thread',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you took part in this Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.THREAD_CHANGE_DECLINED]: {
      subject: 'Your suggestion was not used',
      preheader: 'The owner decided not to apply it.',
      heading: 'Your suggestion was declined',
      intro: 'The owner of “{value}” decided not to apply the change you suggested.',
      bodyLines: ['You can read any reply from the owner in My suggestions.'],
      actionLabel: 'See my suggestions',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you took part in this Thread on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.MCP_SERVER_APPROVED]: {
      subject: 'Your MCP server was approved',
      preheader: 'You can use it in chat now.',
      heading: 'Your MCP server is approved',
      intro: '“{value}” was approved by an admin.',
      bodyLines: [
        'Its tools are available in your chats now. You can switch it off or change its tool permissions any time on the MCP servers page.',
      ],
      actionLabel: 'Open my MCP servers',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you added an MCP server on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.MCP_SERVER_REJECTED]: {
      subject: 'Your MCP server was not approved',
      preheader: 'Open the page to see the reason.',
      heading: 'Your MCP server was not approved',
      intro: '“{value}” was not approved by an admin.',
      bodyLines: [
        'Open the MCP servers page to see the reason. You can remove the server and add a corrected one.',
      ],
      actionLabel: 'Open my MCP servers',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you added an MCP server on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.HIGHLIGHTS_READY]: {
      subject: 'Your highlight clips are ready',
      preheader: 'Download them now: they are deleted soon. Getting them again means paying again.',
      heading: 'Your highlights are ready',
      intro: 'Highlight Studio finished your job.',
      bodyLines: [
        'Preview your clips, edit their titles and tags, and download everything you want to keep.',
        'When the download time ends, your clips, thumbnails, captions, titles, descriptions and tags are permanently deleted. To get them again you must start a new job and pay again.',
      ],
      actionLabel: 'Open my highlights',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: 'Download them before {expiry}.',
      securityNote:
        'You are getting this because you started a job in Highlight Studio on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.HIGHLIGHTS_FAILED]: {
      subject: 'Your highlight job made no clips',
      preheader: 'Open the job to see what happened.',
      heading: 'No clips were made',
      intro: 'Highlight Studio could not make clips from your video.',
      bodyLines: [
        'Open the job to see the reason. You can start a new one with a different video or other settings.',
      ],
      actionLabel: 'Open the job',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you started a job in Highlight Studio on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.YOUTUBE_REAUTH_REQUIRED]: {
      subject: 'Reconnect your YouTube channel',
      preheader: 'Uploads are on hold until you reconnect.',
      heading: 'Your YouTube channel needs to be reconnected',
      intro: 'ClawAI can no longer reach your linked YouTube channel.',
      bodyLines: [
        'Uploads waiting for this channel are on hold. Reconnect it in Highlight Studio to continue. Your clips can still be downloaded.',
      ],
      actionLabel: 'Reconnect YouTube',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you linked a YouTube channel to Highlight Studio on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.DEEP_RESEARCH_NEEDS_ANSWER]: {
      subject: 'Your deep research is waiting for you',
      preheader: 'It reached your spending limit. Add money or finish now before the deadline.',
      heading: 'Your deep research is waiting for you',
      intro: 'The deep research you started reached the spending limit you set.',
      bodyLines: [
        'Open it to add money and continue, or to finish now. If you do not answer by the deadline, we write the report from what was found.',
      ],
      actionLabel: 'Answer now',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you started a deep research job on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.DEEP_RESEARCH_EXPIRING]: {
      subject: 'Your deep research report will be deleted soon',
      preheader: 'Open it to save a copy before its delete date.',
      heading: 'Your deep research report will be deleted soon',
      intro: 'A deep research report you made is close to its delete date.',
      bodyLines: [
        'Open it to see the date and download a copy. After that date the report and its sources are deleted for good.',
      ],
      actionLabel: 'Open my research',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you started a deep research job on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.DEEP_RESEARCH_READY]: {
      subject: 'Your deep research is ready',
      preheader: 'Open Deep research to see the results.',
      heading: 'Your research is ready',
      intro: 'ClawAI finished the deep research you started.',
      bodyLines: ['Open it to read the results and their sources, or add them to a chat.'],
      actionLabel: 'Open my research',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you started a deep research job on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.DEEP_RESEARCH_FAILED]: {
      subject: 'Your deep research did not finish',
      preheader: 'Open Deep research to see what happened.',
      heading: 'Your research did not finish',
      intro: 'The deep research you started stopped before it finished.',
      bodyLines: ['Open it to see what happened and what was collected. You can start a new one.'],
      actionLabel: 'Open my research',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you started a deep research job on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.SEARCH_PROVIDER_OUT_OF_CREDIT]: {
      subject: 'A search provider is out of credit',
      preheader: 'Open the search providers screen to clear it.',
      heading: 'A search provider is out of credit',
      intro: 'A search provider reported that its credit is used up, so ClawAI stopped asking it.',
      bodyLines: [
        'Other providers keep answering. Top up the account with the vendor, then clear the out-of-credit mark on the providers screen.',
      ],
      actionLabel: 'Open search providers',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you are an administrator on ClawAI. You can turn these emails off in your notification settings.',
    },
    [AuthEmailKind.HIGHLIGHT_SOURCE_FETCH_LIMITED]: {
      subject: 'Video fetch: monthly run limit reached',
      preheader: 'Upgrade the plan to restore YouTube links.',
      heading: 'Video fetch: monthly run limit reached',
      intro:
        "Apify refused the paid video fetch because the account's plan reached its monthly run limit.",
      bodyLines: [
        'Fetching is paused until tomorrow (UTC). After upgrading the plan, press Test on the Highlight fetch card to resume at once.',
      ],
      actionLabel: 'Open Highlight settings',
      fallbackNote: 'If the button does not work, copy the address below into your browser:',
      expiryNote: null,
      securityNote:
        'You are getting this because you are an administrator on ClawAI. You can turn these emails off in your notification settings.',
    },
  },
};
