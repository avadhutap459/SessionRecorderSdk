using Microsoft.AspNetCore.Mvc;
using System.Net;
using System.Text.Json;
using VideoUpload_API.Models.Req;
using VideoUpload_API.Models.Res;
using VideoUpload_API.Services.Repository.UnitOfWork;

namespace VideoUpload_API.Controllers
{
    [Route("api/session-capture")]
    [ApiController]
    public class SessionCaptureController : ControllerBase
    {
        private IUnitOfWork _uowRepo;
        private readonly IConfiguration _configuration;

        public SessionCaptureController(IUnitOfWork unitOfWork,
            IConfiguration configuration)
        {
            _uowRepo = unitOfWork;
            _configuration = configuration;
        }


        [HttpPost("create-session")]
        //public async Task<IActionResult> CreateSession([FromQuery] string appName)
        public async Task<IActionResult> CreateSession([FromBody] ClsPlainReq_SessionCreation SessionCreation)
        {
            try
            {
                Guid sessionId = await _uowRepo.SessionRecording.CreateSessionAsync(SessionCreation.appName);

                return Ok(
                    new ClsPlainRes_SessionCreation { isSuccess = true, message = "valid response", statusCode = (int)HttpStatusCode.OK, sessionId = sessionId }
                );
            }
            catch (Exception ex)
            {
                return StatusCode(StatusCodes.Status500InternalServerError,
                    new
                    {
                        error = ex.Message
                    });
            }
        }


        //[HttpPost("{sessionId:guid}/chunks")]
        //[RequestSizeLimit(2_000_000)]
        //public async Task<IActionResult> UploadChunk(
        //    Guid sessionId,
        //    [FromBody] UploadChunkRequest request,
        //    CancellationToken cancellationToken)

        [HttpPost("chunks")]
        [RequestSizeLimit(2_000_000)]
        public async Task<IActionResult> UploadChunk(
            [FromBody] ClsPlainReq_UploadChunk request,
            CancellationToken cancellationToken)
        {
            if (request.SessionId == Guid.Empty)
                return BadRequest(new ClsPlainRes_UploadChunk { isSuccess = false, statusCode = (int)HttpStatusCode.BadRequest, message = "Invalid session ID.", sessionId = request.SessionId == Guid.Empty ? "" : request.SessionId.ToString(), ChunkNumber = request.ChunkNumber, uploaded = false });

            if (request.ChunkNumber < 0)
                return BadRequest(new ClsPlainRes_UploadChunk { isSuccess = false, statusCode = (int)HttpStatusCode.BadRequest, message = "Chunk number must be non-negative.", sessionId = request.SessionId == Guid.Empty ? "" : request.SessionId.ToString(), ChunkNumber = request.ChunkNumber, uploaded = false });

            if (request.Events.ValueKind != JsonValueKind.Array)
                return BadRequest(new ClsPlainRes_UploadChunk { isSuccess = false, statusCode = (int)HttpStatusCode.BadRequest, message = "Events must be a JSON array.", sessionId = request.SessionId == Guid.Empty ? "" : request.SessionId.ToString(), ChunkNumber = request.ChunkNumber, uploaded = false });

            var maxBytes = _configuration.GetValue<int>(
                "SessionReplay:MaxChunkBytes", 2_000_000);

            if (Request.ContentLength is long length &&
                length > maxBytes)
            {
                return StatusCode(413 , new ClsPlainRes_UploadChunk { isSuccess = false, statusCode = 413, message = "Chunk is too large.", sessionId = request.SessionId == Guid.Empty ? "" : request.SessionId.ToString(), ChunkNumber = request.ChunkNumber, uploaded = false });
            }

            try
            {
                string rootFolder = _configuration.GetValue<string>("rootPath");

                await _uowRepo.SessionRecording.SaveChunkAsync(
                    request.SessionId,
                    request.ChunkNumber,
                    rootFolder,
                    request.AppName,
                    request.Events,
                    cancellationToken);

                return Ok(new ClsPlainRes_UploadChunk { isSuccess = true, statusCode = (int)HttpStatusCode.OK, message = "Chunk uploaded successfully", sessionId = request.SessionId == Guid.Empty ? "" : request.SessionId.ToString(), ChunkNumber = request.ChunkNumber, uploaded = true });
            }
            catch (InvalidOperationException ex)
            {
                return Conflict(new { error = ex.Message });
            }
        }


    }
}
