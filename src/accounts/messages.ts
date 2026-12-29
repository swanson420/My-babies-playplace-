export const MESSAGES = {
  invalidPinFormat: 'Pick 4 numbers, like 0042.',
  wrongPin: (triesLeft?: number) => {
    if (triesLeft === undefined) return 'Oops! Wrong PIN. Try again.';
    return triesLeft === 1 ? 'Oops! Wrong PIN. 1 try left.' : `Oops! Wrong PIN. ${triesLeft} tries left.`;
  },
  locked: (secondsLeft: number) => {
    const mins = Math.max(1, Math.ceil(secondsLeft / 60));
    return mins === 1
      ? 'Too many tries. Wait 1 minute and try again.'
      : `Too many tries. Wait ${mins} minutes and try again.`;
  },
  accountOff: 'This spot is paused right now. Ask your grown-up.',
  notFound: 'We could not find that person.',
  notLoggedIn: 'Please tap your picture and log in first.',
  adminOnly: 'Only the grown-up can do that.',
  setupAlreadyDone: 'Setup is already done.',
  badSetupCode: 'That setup code did not match.',
  badRecoveryCode: 'That reset code did not match.',
  welcomeBack: (name: string) => `Hi ${name}! You are in.`,
  pinWasReset: 'Your grown-up gave you a new PIN. You are in!',
  loggedOut: 'All done. See you soon!',
  badActiveValue: 'Pick on or off.',
  nothingToChange: 'Pick something to change first.',
  badName: 'That name will not work. Try a different one.',
  badAvatar: 'That picture will not work. Try a different one.',
  badColor: 'That color will not work. Try a different one.',
  badNewId: 'That ID will not work. Use only letters, numbers, - and _.',
  duplicateId: 'That person ID is already used.',
  badDevice: 'Device ID is missing.',
  tryAgain: 'Something just changed. Please put in your PIN again.',
  siteFull: 'This site already has all 5 people.',
  justAdded: 'You just added that person.',
  personInUse: 'That person can only be turned off, not removed.',
  removed: 'Removed!',
  saved: 'Saved!',
  unlocked: 'All clear. Try again!',
} as const;
