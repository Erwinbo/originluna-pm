"""Task children facade: dependencies, subtasks, comments, attachments, tags.

Re-exports the task path helpers from ``app.tasks`` so routes can simply
``from . import models_tasks`` for every task-related operation.
"""
from __future__ import annotations

from .attachments import (  # noqa: F401  (re-exported API)
    MAX_UPLOAD_BYTES,
    add_comment,
    add_subtask,
    create_link,
    delete_comment,
    delete_link,
    delete_subtask,
    get_attachment,
    get_comment,
    get_subtask,
    record_attachment,
    resolve_attachment_path,
    safe_upload_name,
    store_upload,
    update_subtask,
)
from .tags import (  # noqa: F401
    delete_tag,
    get_or_create_tag,
    list_tags,
    set_task_tags,
    update_tag,
)
from .tasks import (  # noqa: F401
    attach_meta,
    create_task,
    decorate_task,
    delete_task,
    get_task,
    move_task,
    resolve_task_ref,
    task_detail,
    task_query,
    update_task,
    wip_state,
)
