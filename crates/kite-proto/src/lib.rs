//! Shared binary wire framing and serde protocol contracts for KITE Studio.

pub mod affinity;
pub mod agent;
pub mod analysis;
pub mod app_update;
pub mod batch;
pub mod blender;
pub mod campaign;
pub mod copilot;
pub mod discovery;
pub mod docking;
pub mod engine_manager;
pub mod error;
pub mod feedback;
pub mod frame;
pub mod md;
pub mod project;
pub mod time;

pub use affinity::*;
pub use agent::*;
pub use analysis::*;
pub use app_update::*;
pub use batch::*;
pub use blender::*;
pub use campaign::*;
pub use copilot::*;
pub use discovery::*;
pub use docking::*;
pub use engine_manager::*;
pub use error::*;
pub use feedback::*;
pub use frame::*;
pub use md::*;
pub use project::*;
pub use time::*;
