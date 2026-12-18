// The deck stage: draws the screen for the current mode, or the prompt / done card over it.
import { state } from '../core/state.js';
import { MODE } from '../core/constants.js';
import { paceFit } from '../widgets/pace.js';
import { restorePagers } from '../widgets/pager.js';
import { renderPromptView } from './prompts.js';
import { renderDoneView } from './done.js';
import { renderAppsView } from './apps.js';
import { renderMacrosView } from './macros.js';
import { renderQuotaView, reportQuota } from './quota.js';
import { renderStandbyStage } from './standby.js';

export function renderStage(animate = false) {
  const stage = document.getElementById('deck-stage');
  if (state.cliPrompt) {
    stage.innerHTML = renderPromptView();
    return;
  }
  if (state.cliDone) {
    stage.innerHTML = renderDoneView();
    return;
  }
  if (state.mode === MODE.APPS) stage.innerHTML = renderAppsView(animate);
  else if (state.mode === MODE.MACROS) stage.innerHTML = renderMacrosView(animate);
  else if (state.mode === MODE.QUOTA) { stage.innerHTML = renderQuotaView(animate); paceFit(); reportQuota(); }
  else if (state.mode === MODE.STANDBY) stage.innerHTML = renderStandbyStage(animate);
  restorePagers();
}
