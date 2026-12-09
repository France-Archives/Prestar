import { SELF_ACTION, isSelfAction } from "../middleware/selfAction.js";
import { BorrowRequest } from "../models/index.js";
import {
  BorrowFlowError,
  cancelBorrowRequest,
  cancelBorrowRequestAsStaff,
  createBorrowRequest,
  getAvailableCopiesForRequest,
  getPickupCheck,
  listBorrowRequestsQueue,
  listMyBorrowRequests,
  pickupBook,
  rejectPickupBook,
  reviewBorrowRequest,
} from "../services/borrowFlowService.js";

export async function cancelRequest(req, res) {
  try {
    const result = await cancelBorrowRequest({
      requestId: req.resourceId,
      userId: req.user.id,
    });
    return res.status(200).json({
      message: "Borrow request cancelled successfully.",
      data: result,
      request: result,
    });
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    console.error("Cancel borrow request error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function cancelRequestAsStaff(req, res, next) {
  try {
    const result = await cancelBorrowRequestAsStaff({
      requestId: req.resourceId,
      staffId: req.user.id,
      reason: req.body?.reason,
    });
    return res.status(200).json({ message: "Borrow request cancelled.", data: result, request: result });
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({ code: error.code, message: error.message, error: error.message });
    }
    return next(error);
  }
}

export async function createRequest(req, res) {
  try {
    const request = await createBorrowRequest({
      userId: req.user.id,
      bookId: req.validatedInput.book_id,
      requestedDays: req.validatedInput.requested_days,
      quantity: req.validatedInput.quantity,
    });
    return res.status(201).json({
      message: "Borrow request approved and copy reserved successfully.",
      request,
    });
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status || 400).json({
        message: error.message,
      });
    }
    console.error("Create borrow request error:", error);
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function listMyRequests(req, res) {
  try {
    const result = await listMyBorrowRequests(req.user.id, req.pagination);
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    console.error("List my requests error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function listRequestsQueue(req, res) {
  try {
    const result = await listBorrowRequestsQueue(req.pagination);
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    console.error("List requests queue error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function getAvailableCopies(req, res) {
  try {
    const copies = await getAvailableCopiesForRequest(req.resourceId);
    return res.status(200).json({ copies });
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    console.error("Get available copies error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function reviewRequest(req, res) {
  try {
    const result = await reviewBorrowRequest({
      requestId: req.resourceId,
      reviewerId: req.user.id,
      decision: req.reviewInput.decision,
      remarks: req.reviewInput.remarks,
      copyId: req.reviewInput.copy_id,
    });
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
        ...(error.reasons?.length ? { reasons: error.reasons } : {}),
      });
    }
    console.error("Review borrow request error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function approveRequest(req, res) {
  try {
    const input = req.approveInput || {};
    const result = await reviewBorrowRequest({
      requestId: req.resourceId,
      reviewerId: req.user.id,
      decision: "approve",
      remarks: input.remarks || "",
      copyId: input.copy_id || input.copyId,
    });
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
        ...(error.reasons?.length ? { reasons: error.reasons } : {}),
      });
    }
    console.error("Approve borrow request error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function rejectRequest(req, res) {
  try {
    const input = req.rejectInput || {};
    const result = await reviewBorrowRequest({
      requestId: req.resourceId,
      reviewerId: req.user.id,
      decision: "reject",
      remarks: input.remarks || "",
    });
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    console.error("Reject borrow request error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function confirmHandover(req, res) {
  try {
    const input = req.handoverInput || {};
    const result = await pickupBook({
      requestId: req.resourceId,
      issuerId: req.user.id,
      copyBarcode: input.copyBarcode,
    });
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
        ...(error.reasons?.length ? { reasons: error.reasons } : {}),
      });
    }
    console.error("Confirm pickup handover error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function batchHandover(req, res) {
  try {
    const items = req.batchItems;
    const rows = await BorrowRequest.findAll({
      where: { request_id: items.map((i) => i.requestId) },
      attributes: ["request_id", "user_id"],
    });
    if (new Set(rows.map((r) => r.user_id)).size > 1) {
      const message = "A batch can only release books for one student.";
      return res.status(422).json({ code: "BATCH_MIXED_STUDENTS", message, error: message });
    }
    const known = new Set(rows.map((r) => Number(r.request_id)));
    const owners = new Map(rows.map((r) => [Number(r.request_id), r.user_id]));
    const results = [];
    for (const { requestId, copyBarcode } of items) {
      if (!known.has(requestId)) {
        results.push({ requestId, ok: false, code: "REQUEST_NOT_FOUND", message: "Borrow request not found." });
        continue;
      }
      if (isSelfAction(req.user.id, owners.get(requestId))) {
        results.push({ requestId, ok: false, code: SELF_ACTION.code, message: SELF_ACTION.message });
        continue;
      }
      try {
        const loan = await pickupBook({ requestId, issuerId: req.user.id, copyBarcode });
        results.push({ requestId, ok: true, loan });
      } catch (error) {
        if (error instanceof BorrowFlowError) {
          results.push({ requestId, ok: false, code: error.code, message: error.message });
        } else {
          console.error("Batch pickup error:", error.message);
          results.push({ requestId, ok: false, code: "INTERNAL", message: "Could not release this book." });
        }
      }
    }
    const released = results.filter((r) => r.ok).length;
    return res.status(200).json({ data: { results, released, failed: results.length - released } });
  } catch (error) {
    console.error("Batch handover error:", error.message);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function rejectHandover(req, res) {
  try {
    const input = req.rejectPickupInput || {};
    const result = await rejectPickupBook({
      requestId: req.resourceId,
      staffId: req.user.id,
      remarks: input.remarks,
      reasonCode: input.reasonCode,
    });
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    console.error("Reject pickup handover error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function getRequestPickupCheck(req, res) {
  try {
    const result = await getPickupCheck(req.resourceId);
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    console.error("Get request pickup check error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}


