/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAthenaMediaService } from '../../../../platform/athenaMedia/common/athenaMedia.js';
import { registerMainProcessRemoteService } from '../../../../platform/ipc/electron-browser/services.js';

registerMainProcessRemoteService(IAthenaMediaService, 'athenaMedia');

