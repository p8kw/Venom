import { LabelBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { settingBounds } from '../../../config/defaults.js';
import { messages } from '../../utils/messages.js';

/** inputs: [{ id, label, value, placeholder, minimum, maximum }] */
function modal(id, title, inputs) {
  return new ModalBuilder().setCustomId(id).setTitle(title).addLabelComponents(...inputs.map(input => {
    const field = new TextInputBuilder().setCustomId(input.id).setStyle(TextInputStyle.Short).setRequired(true)
      .setMinLength(input.minimum).setMaxLength(input.maximum);
    if (input.value !== undefined) field.setValue(String(input.value));
    if (input.placeholder) field.setPlaceholder(input.placeholder);
    return new LabelBuilder().setLabel(input.label).setTextInputComponent(field);
  }));
}

const number = (id, label, value, [from, to]) => ({ id, label, value, placeholder: `${from} - ${to}`, minimum: 1, maximum: 3 });

export const limitModal = settings => modal('limit:set', messages.buttons.limit, [
  number('limit', messages.questions.limit, settings.limit, settingBounds.limit)
]);

export const thresholdsModal = settings => modal('thresholds:set', messages.buttons.thresholds, [
  number('enforceThreshold', messages.questions.enforce, settings.enforceThreshold, settingBounds.enforceThreshold),
  number('reviewThreshold', messages.questions.review, settings.reviewThreshold, settingBounds.reviewThreshold),
  number('correlationSeconds', messages.questions.correlation, settings.correlationSeconds, settingBounds.correlationSeconds)
]);

export const ownerModal = adding => modal(adding ? 'owner:add' : 'owner:remove', adding ? messages.help.addOwner : messages.help.removeOwner, [
  { id: 'userId', label: messages.questions.userId, placeholder: '123456789012345678', minimum: 17, maximum: 24 }
]);
